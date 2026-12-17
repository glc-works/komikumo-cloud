import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vite-plus/test";
import { UiSelect } from "../src/components/UiSelect";

describe("UiSelect", () => {
  const genreOptions = [
    { value: "", label: "Semua Genre" },
    { value: "shounen", label: "Shounen", meta: "29", keywords: ["tournament"] },
    { value: "action", label: "Action", meta: "113", keywords: ["murim"] },
    {
      value: "sports",
      label: "Sports",
      meta: "7",
      keywords: ["sport", "olahraga", "football", "soccer"],
    },
    {
      value: "football",
      label: "Football",
      meta: "5",
      keywords: ["soccer", "sepak bola"],
    },
  ];

  test("ranks exact/prefix matches first and matches bilingual Indonesian keywords", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(
      <UiSelect
        searchable
        ariaLabel="Semua Genre"
        searchPlaceholder="Cari genre…"
        value=""
        onChange={onChange}
        options={genreOptions}
      />,
    );

    const trigger = screen.getByRole("combobox", { name: "Semua Genre" });
    await user.click(trigger);

    const input = screen.getByPlaceholderText("Cari genre…");
    await user.type(input, "sport");

    const options = screen.getAllByRole("option");
    expect(options.length).toBeGreaterThan(0);
    expect(options[0]).toHaveTextContent(/Sports/i);

    await user.clear(input);
    await user.type(input, "sepak bola");
    const idOptions = screen.getAllByRole("option");
    expect(idOptions[0]).toHaveTextContent(/Football/i);
  });

  test("closes open searchable dropdown on Escape and on external window scroll, but stays open on internal list scroll", async () => {
    const user = userEvent.setup();
    render(
      <UiSelect
        searchable
        ariaLabel="Semua Genre"
        searchPlaceholder="Cari genre…"
        value=""
        onChange={() => {}}
        options={genreOptions}
      />,
    );

    const trigger = screen.getByRole("combobox", { name: "Semua Genre" });
    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");

    // Escape inside search input must close immediately
    const input = screen.getByPlaceholderText("Cari genre…");
    fireEvent.keyDown(input, { key: "Escape" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");

    // Reopen -> scrolling inside the dropdown list must keep it open
    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    const listbox = screen.getByRole("listbox");
    fireEvent.scroll(listbox);
    expect(trigger).toHaveAttribute("aria-expanded", "true");

    // Scrolling the page window must auto-close the dropdown so it never floats detached
    fireEvent.scroll(window);
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });
});
