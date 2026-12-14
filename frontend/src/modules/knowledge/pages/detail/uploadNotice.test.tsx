import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { desktopTestTranslation as t, installDesktopTestDOM } from "@/test/desktopResourceFixtures";
const mocks = vi.hoisted(() => ({ availability: "ready", write: true, start: vi.fn(), refresh: vi.fn(), batchMove: vi.fn(), readOnly: false, scene: "general", source: "manual", load: vi.fn().mockResolvedValue(undefined) }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t }) }));
vi.mock("@/components/auth", () => ({ AgentAppsAuth: { getUserInfo: () => ({}) } }));
vi.mock("@/components/request", () => ({ BASE_URL: "", axiosInstance: { get: vi.fn().mockResolvedValue({ data: { ready: true } }) }, localizeErrorCode: (_code: string, fallback: string) => fallback }));
vi.mock("@/modules/knowledge/utils/polling", () => ({ default: class { start = mocks.start; cancel() {} } }));
vi.mock("@/modules/knowledge/utils/request", () => ({ TaskServiceApi: () => ({ listTasks: vi.fn() }), DocumentServiceApi: () => ({ documentServiceAllDocumentTags: vi.fn().mockResolvedValue({ data: { tags: [] } }) }) }));
vi.mock("@/modules/knowledge/store/dataset_permission", () => ({ useDatasetPermissionStore: (selector: (state: unknown) => unknown) => selector({ currentDataset: { dataset_id: "ds", display_name: "手册", scene: mocks.scene, source_type: mocks.source, desc: "资料库简介" }, loadDataset: mocks.load, hasOnlyReadPermission: () => mocks.readOnly, hasUploadPermission: () => !mocks.readOnly, hasWritePermission: () => !mocks.readOnly && mocks.write }) }));
vi.mock("@/hooks/useModelFeatures", () => ({ fetchModelFeatures: vi.fn().mockResolvedValue({}), isImageEmbedRequired: () => false, MODEL_FEATURES_CHANGED_EVENT: "features" }));
vi.mock("@/modules/modelProvider/contexts/RAGComponentContext", () => ({ useRAGComponent: () => ({ availability: mocks.availability }) }));
vi.mock("@/modules/user/uiPreferencesApi", () => ({ fetchUserUiPreferences: vi.fn().mockResolvedValue({ document_parsing_enabled: true }), USER_UI_PREFERENCES_CHANGED_EVENT: "preferences" }));
vi.mock("./components/KnowledgeTable", async () => {
  const { forwardRef, useImperativeHandle } = await import("react");
  return { default: forwardRef((_props, ref) => {
    useImperativeHandle(ref, () => ({ refresh: mocks.refresh, openBatchMove: mocks.batchMove }));
    return <div data-testid="document-table" />;
  }) };
});
vi.mock("./components/ImportKnowledgeModal", async () => ({ default: (await import("react")).forwardRef(() => null) }));
vi.mock("./components/ImportTaskManage", async () => ({ default: (await import("react")).forwardRef(() => null) }));
vi.mock("./components/ImportTaskList", () => ({ TaskTab: {} }));
vi.mock("@/modules/knowledge/paper/PaperLibrary", () => ({ default: () => <div data-testid="paper-library" /> }));
vi.mock("@/modules/knowledge/paper/pdfUpload", () => ({ createPaperPdfUploader: () => vi.fn() }));
vi.mock("@/modules/knowledge/components/KnowledgeBaseSyncNow", () => ({ default: () => null }));
import Detail from "./index";
afterEach(cleanup);
beforeEach(() => { mocks.availability = "ready"; mocks.write = true; mocks.readOnly = false; mocks.scene = "general"; mocks.source = "manual"; vi.clearAllMocks(); });
async function renderDetail() {
  installDesktopTestDOM();
  await act(async () => { render(<MemoryRouter initialEntries={["/ds"]}><Routes><Route path="/:id" element={<Detail />} /></Routes></MemoryRouter>); });
}

it("places installed official library actions next to search above the full-width table", async () => {
  mocks.source = "official_installed";
  await renderDetail();
  expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: t("layout.knowledgeBase") })).toBeVisible();
  expect(screen.getByText("资料库简介")).toBeVisible();
  const toolbar = screen.getByRole("group", { name: t("knowledge.libraryActions") });
  expect(toolbar).toContainElement(screen.getByRole("searchbox"));
  const buttons = within(toolbar).getAllByRole("button").filter(button => button.textContent);
  expect(buttons.map(button => button.textContent)).toEqual([
    t("knowledge.createFolder"), t("knowledge.importFile"), t("knowledge.batchActions"),
  ]);
  expect(toolbar.nextElementSibling).toContainElement(screen.getByTestId("document-table"));
});

it("keeps search and batch move connected to the document table", async () => {
  await renderDetail();
  expect(screen.getByRole("complementary", { name: t("knowledge.libraryActions") })).toBeVisible();
  const search = screen.getByRole("searchbox", { name: t("knowledge.searchDocPlaceholder") });
  fireEvent.change(search, { target: { value: "guide" } });
  fireEvent.keyDown(search, { key: "Enter", code: "Enter", charCode: 13, keyCode: 13 });
  expect(mocks.refresh).toHaveBeenCalledWith("guide");
  fireEvent.click(screen.getByRole("button", { name: new RegExp(t("knowledge.batchActions")) }));
  fireEvent.click(await screen.findByText(t("knowledge.batchMove")));
  expect(mocks.batchMove).toHaveBeenCalledOnce();
});

it.each(["manual", "official_installed"])("keeps read-only documents searchable without mutation controls (%s)", async (source) => {
  mocks.source = source;
  mocks.readOnly = true;
  await renderDetail();
  expect(screen.getByTestId("document-table")).toBeVisible();
  expect(screen.getByRole("searchbox", { name: t("knowledge.searchDocPlaceholder") })).toBeVisible();
  expect(screen.queryByRole("button", { name: t("knowledge.importFile") })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: t("knowledge.createFolder") })).not.toBeInTheDocument();
});

it.each(["manual", "official_installed"])("continues rendering paper collections with their own library (%s)", async (source) => {
  mocks.source = source;
  mocks.scene = "academic_papers";
  await renderDetail();
  expect(screen.getByTestId("paper-library")).toBeVisible();
  expect(screen.queryByTestId("document-table")).not.toBeInTheDocument();
});
it("shows WAITING tasks as background queueing without an upload warning", async () => {
  installDesktopTestDOM();
  await act(async () => { render(<MemoryRouter initialEntries={["/ds"]}><Routes><Route path="/:id" element={<Detail />} /></Routes></MemoryRouter>); });
  const poll = mocks.start.mock.calls[mocks.start.mock.calls.length - 1]![0];
  await act(async () => poll.onSuccess({ data: { tasks: [{ task_id: "queued", task_state: "WAITING" }], total_size: 1 } }));
  expect(screen.queryByText(t("knowledge.documentUploadingKeepTabOpen"))).not.toBeInTheDocument();
  expect(screen.getByText(t("knowledge.documentsQueuedForParsing", { count: 1 }))).toBeVisible();
});

for (const availability of ["missing", "checking", "error"]) {
  it(`keeps local folder and task operations usable when RAG is ${availability}`, async () => {
    installDesktopTestDOM();
    mocks.availability = availability;
    mocks.write = true;
    await act(async () => { render(<MemoryRouter initialEntries={["/ds"]}><Routes><Route path="/:id" element={<Detail />} /></Routes></MemoryRouter>); });
    expect(screen.getByRole("button", { name: t("knowledge.createFolder") })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: t("knowledge.importFile") }));
    expect(await screen.findByRole("menuitem", { name: t("knowledge.taskManageParse") })).not.toHaveAttribute("aria-disabled", "true");
    fireEvent.click(screen.getByRole("button", { name: t("knowledge.batchActions") }));
    expect(await screen.findByRole("menuitem", { name: t("knowledge.batchMove") })).not.toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("menuitem", { name: t("knowledge.batchDelete") })).not.toHaveAttribute("aria-disabled", "true");
  });
}
it.each(["manual", "official_installed"])("does not grant folder or batch write operations to an upload-only user (%s)", async (source) => {
  mocks.source = source;
  installDesktopTestDOM();
  mocks.availability = "missing";
  mocks.write = false;
  await act(async () => { render(<MemoryRouter initialEntries={["/ds"]}><Routes><Route path="/:id" element={<Detail />} /></Routes></MemoryRouter>); });
  expect(screen.queryByRole("button", { name: t("knowledge.createFolder") })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: t("knowledge.batchActions") })).not.toBeInTheDocument();
});
