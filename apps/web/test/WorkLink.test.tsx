import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vite-plus/test";
import { WorkLink } from "../src/components/WorkLink";

describe("WorkLink", () => {
  test("opens in the app on a plain click or Enter, and leaves new-tab clicks to the browser", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    render(
      <WorkLink workId="wrk a/b" onOpen={onOpen}>
        Title
      </WorkLink>,
    );
    const link = screen.getByRole("link", { name: "Title" });
    expect(link).toHaveAttribute("href", "/work/wrk%20a%2Fb");

    // fireEvent returns false once a handler has stopped the browser from following the link.
    expect(fireEvent.click(link)).toBe(false);
    expect(onOpen).toHaveBeenCalledTimes(1);

    link.focus();
    await user.keyboard("{Enter}");
    expect(onOpen).toHaveBeenCalledTimes(2);

    // Keeps the test page in place without hiding what WorkLink itself does.
    const seen: boolean[] = [];
    const stay = (e: Event) => {
      seen.push(e.defaultPrevented);
      e.preventDefault();
    };
    window.addEventListener("click", stay);
    for (const modifier of ["ctrlKey", "metaKey", "shiftKey", "altKey"]) {
      fireEvent.click(link, { [modifier]: true });
    }
    window.removeEventListener("click", stay);
    expect(seen).toEqual([false, false, false, false]);
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  test("offline samples open in the app and link to no page", async () => {
    const onOpen = vi.fn();
    render(
      <WorkLink workId="preview-frieren" className="catalog-card" onOpen={onOpen}>
        Sample
      </WorkLink>,
    );
    expect(screen.queryByRole("link")).toBeNull();
    await userEvent.setup().click(screen.getByRole("button", { name: "Sample" }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});
