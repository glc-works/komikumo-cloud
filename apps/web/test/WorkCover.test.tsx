import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, test } from "vite-plus/test";
import { WorkCover } from "../src/components/WorkCover";

describe("WorkCover", () => {
  test("caches loaded cover URLs so duplicate and remounted cards paint immediately without opacity:0 stuck state", () => {
    const coverUrl = "/v1/media/covers/cov_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const { container, unmount } = render(
      <WorkCover
        title="Chiikawa"
        coverUrl={coverUrl}
        apiBase="https://msync-api.glcode.id"
        className="catalog-cover"
      />,
    );

    const img = container.querySelector("img") as HTMLImageElement;
    expect(img).toBeTruthy();
    expect(img.src).toBe(`https://msync-api.glcode.id${coverUrl}`);
    expect(img).not.toHaveClass("loaded");

    fireEvent.load(img);
    expect(img).toHaveClass("loaded");
    unmount();

    // Remounting the same cover (e.g. Top 10 duplicate or filter switch) must start loaded on frame 1
    const second = render(
      <WorkCover
        title="Chiikawa"
        coverUrl={coverUrl}
        apiBase="https://msync-api.glcode.id"
        className="rankings-thumb"
      />,
    );
    const secondImg = second.container.querySelector("img") as HTMLImageElement;
    expect(secondImg).toHaveClass("loaded");
    expect(secondImg.getAttribute("loading")).toBe("eager");
  });

  test("falls back to editorial initials when host is blocked or image fails", () => {
    render(
      <WorkCover
        title="Solo Leveling"
        coverUrl="https://asuracomic.net/cover.jpg"
        className="catalog-cover"
      />,
    );
    expect(screen.getByText("SL")).toBeInTheDocument();
    expect(screen.getByText("Solo Leveling")).toBeInTheDocument();

    const failCover = render(
      <WorkCover
        title="Blue Lock"
        coverUrl="/v1/media/covers/cov_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
        apiBase="https://msync-api.glcode.id"
        className="catalog-cover"
      />,
    );
    const img = failCover.container.querySelector("img") as HTMLImageElement;
    fireEvent.error(img);
    expect(failCover.getByText("BL")).toBeInTheDocument();
  });
});
