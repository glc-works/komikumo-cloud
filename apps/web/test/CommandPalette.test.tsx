import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { CommandPalette } from "../src/components/CommandPalette";

afterEach(() => {
  cleanup();
});

describe("CommandPalette Help Center search", () => {
  test("surfaces Help Center and Troubleshooting topics in Ctrl+K and invokes onNavigateDoc", async () => {
    const user = userEvent.setup();
    const onNavigate = vi.fn();
    const onNavigateDoc = vi.fn();

    render(
      <CommandPalette
        lang="id"
        theme="dark"
        works={[]}
        onNavigate={onNavigate}
        onNavigateDoc={onNavigateDoc}
        onToggleTheme={vi.fn()}
        onToggleLang={vi.fn()}
      />,
    );

    await user.click(screen.getByRole("button", { name: /Buka pencarian cepat/i }));
    const input = screen.getByPlaceholderText(/panduan, atau troubleshooting/i);
    await user.type(input, "cloudflare");

    const item = screen.getByText("Solusi Masalah Umum & Diagnosis Mandiri");
    expect(item).toBeTruthy();
    await user.click(item);
    expect(onNavigateDoc).toHaveBeenCalledWith("troubleshooting");
  });
});
