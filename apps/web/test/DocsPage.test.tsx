import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { DocsPage } from "../src/components/DocsPage";

afterEach(() => {
  cleanup();
});

describe("DocsPage structured Help Center", () => {
  test("renders Getting Started by default and switches topics via sidebar tabs and pager", () => {
    const onNavigateDownload = vi.fn();
    const onNavigateFaq = vi.fn();
    render(
      <DocsPage lang="id" onNavigateDownload={onNavigateDownload} onNavigateFaq={onNavigateFaq} />,
    );

    expect(screen.getByText("Install Aplikasi & Pilih Perangkat yang Tepat")).toBeTruthy();
    expect(screen.getByText("Cara Pasang APK di HP Android")).toBeTruthy();

    fireEvent.click(
      screen.getByRole("tab", {
        name: /Cara Kerja Repo Ekstensi, Local Source & Self-Hosted/i,
      }),
    );
    expect(
      screen.getByText("Kenapa Aplikasi Kosong di Awal & Cara Kerja Sumber Bacaan"),
    ).toBeTruthy();
    expect(screen.getByText("https://example.com/index.min.json")).toBeTruthy();
    expect(screen.queryByText(/keiyoushi/i)).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: /Solusi Masalah Umum & Diagnosis Mandiri/i }));
    expect(screen.getByText("Solusi Masalah yang Paling Sering Terjadi")).toBeTruthy();
    expect(screen.getByText(/Cloudflare/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Halaman Unduh →" }));
    expect(onNavigateDownload).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "FAQ & Hak Cipta" }));
    expect(onNavigateFaq).toHaveBeenCalledTimes(1);
  });

  test("filters sidebar topics by keyword and honors initialTopic deep-link", () => {
    render(<DocsPage lang="en" initialTopic="troubleshooting" onNavigateDownload={vi.fn()} />);

    expect(screen.getByText("Common Issues & Quick Fixes")).toBeTruthy();

    const searchInput = screen.getByRole("searchbox", { name: "Filter help topics" });
    fireEvent.change(searchInput, { target: { value: "cloudflare" } });
    expect(screen.getAllByRole("tab")).toHaveLength(1);
    expect(screen.getByRole("tab", { name: /Common Issues/i })).toBeTruthy();
  });
});
