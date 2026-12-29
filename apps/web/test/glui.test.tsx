import { GluiAttribution, GluiProvider } from "@glc-works/glui";
import { render, screen } from "@testing-library/react";
import { describe, expect, test } from "vite-plus/test";
import { komikumoGluiDirection, komikumoGluiLocale, komikumoGluiMessages } from "../src/lib/glui";

describe("Komikumo Hub glUI bridge", () => {
  test("maps Indonesian, English, and Arabic RTL locales and messages cleanly", () => {
    expect(komikumoGluiLocale("id")).toBe("id");
    expect(komikumoGluiDirection("id")).toBe("ltr");
    expect(komikumoGluiDirection("ar")).toBe("rtl");

    const idMsgs = komikumoGluiMessages("id");
    expect(idMsgs.dialogClose).toBe("Tutup");
    expect(idMsgs.attributionPrefix).toBe("Dibangun dengan");
    expect(idMsgs.attributionBy).toBe("oleh GLC Works");

    const enMsgs = komikumoGluiMessages("en");
    expect(enMsgs.paletteTitle).toBe("Quick Search");
  });

  test("renders GluiAttribution with localized Indonesian copy inside GluiProvider", () => {
    render(
      <GluiProvider
        theme="dark"
        locale={komikumoGluiLocale("id")}
        dir={komikumoGluiDirection("id")}
        messages={komikumoGluiMessages("id")}
        wrapContainer={false}
      >
        <GluiAttribution variant="minimal" />
      </GluiProvider>,
    );

    const link = screen.getByRole("link", { name: /Dibangun dengan glUI oleh GLC Works/i });
    expect(link).toHaveAttribute("href", "https://ui.glcode.id");
    expect(link).toHaveAttribute("data-slot", "glui-attribution");
  });
});
