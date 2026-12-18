import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import DaymarkWorkspace from "../components/daymark/workspace";
import { STORAGE_KEY } from "../components/daymark/types";
import { copy } from "../components/daymark/copy";

jest.mock("../components/actions/logout-action", () => ({ logout: jest.fn() }));
const t = copy.en;
beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true, value() { this.setAttribute("open", ""); },
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true, value() { this.removeAttribute("open"); },
  });
  Object.defineProperty(window.crypto, "randomUUID", {
    configurable: true, value: () => "12345678-1234-4234-8234-123456789abc",
  });
});

test("creates and completes a task and keeps it after remount", async () => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({tasks: [], projects: []}));
  const { unmount } = render(<DaymarkWorkspace />);
  await waitFor(() => expect(screen.getAllByRole("button", { name: t.addTask })[0]).toBeEnabled());
  fireEvent.click(screen.getAllByRole("button", { name: t.addTask })[0]);
  const dialog = screen.getByRole("dialog");
  fireEvent.change(within(dialog).getByLabelText(t.title), {target: {value: "Ship Daymark"}});
  fireEvent.click(within(dialog).getByRole("button", {name: t.save}));
  await screen.findByText("Ship Daymark", {selector: ".dm-task-main strong"});
  fireEvent.click(screen.getByRole("button", {name: t.markDone + ": Ship Daymark"}));
  await waitFor(() => expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).tasks[0].completed).toBe(true));
  unmount();
  render(<DaymarkWorkspace />);
  await screen.findByRole("button", {name: t.undo + ": Ship Daymark"});
});

test("language is changed only in Settings and persists after remount", async () => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ tasks: [], projects: [] }));
  const { container, unmount } = render(<DaymarkWorkspace />);
  await waitFor(() => expect(screen.getAllByRole("button", { name: t.addTask })[0]).toBeEnabled());
  expect(within(container.querySelector(".dm-topbar") as HTMLElement).queryByRole("button", { name: "فارسی" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Settings" }));
  const englishOptions = screen.getByRole("group", { name: "Language" });
  expect(within(englishOptions).getByRole("button", { name: "English" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(within(englishOptions).getByRole("button", { name: "فارسی" }));
  expect(container.querySelector(".dm-shell")).toHaveAttribute("dir", "rtl");
  expect(container.querySelector(".dm-shell")).toHaveAttribute("lang", "fa");
  expect(localStorage.getItem("daymark-language")).toBe("fa");
  expect(within(screen.getByRole("group", { name: "زبان" })).getByRole("button", { name: "فارسی" })).toHaveAttribute("aria-pressed", "true");
  unmount();
  const reopened = render(<DaymarkWorkspace />);
  await waitFor(() => expect(reopened.container.querySelector(".dm-shell")).toHaveAttribute("lang", "fa"));
  fireEvent.click(screen.getByRole("button", { name: "تنظیمات" }));
  const persianOptions = await screen.findByRole("group", { name: "زبان" });
  fireEvent.click(within(persianOptions).getByRole("button", { name: "English" }));
  expect(reopened.container.querySelector(".dm-shell")).toHaveAttribute("dir", "ltr");
  expect(localStorage.getItem("daymark-language")).toBe("en");
}, 15000);
