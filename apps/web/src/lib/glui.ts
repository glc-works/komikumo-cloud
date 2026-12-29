import type { GluiDirection, GluiMessages } from "@glc-works/glui";
import type { Lang } from "./i18n";

export function komikumoGluiLocale(lang: Lang): string {
  return lang || "en";
}

export function komikumoGluiDirection(lang: Lang): GluiDirection {
  return lang === "ar" ? "rtl" : "ltr";
}

/**
 * Localizes key `@glc-works/glui` interactive labels for Komikumo Hub,
 * falling back to glUI defaults for any unspecified keys.
 */
export function komikumoGluiMessages(lang: Lang): Partial<GluiMessages> {
  if (lang === "id") {
    return {
      dialogClose: "Tutup",
      paletteClose: "Tutup",
      paletteTitle: "Pencarian Cepat",
      palettePlaceholder: "Cari judul, halaman, panduan, atau troubleshooting…",
      paletteEmpty: "Tidak ada hasil yang cocok",
      comboboxSearchPlaceholder: "Ketik untuk mencari…",
      comboboxEmpty: "Tidak ada pilihan yang cocok",
      comboboxClear: "Hapus pilihan",
      selectPlaceholder: "Pilih opsi",
      confirmCancel: "Batal",
      confirmAction: "Konfirmasi",
      toastDismiss: "Tutup notifikasi",
      alertDismiss: "Tutup peringatan",
      queryLoading: "Memuat…",
      queryRetry: "Coba lagi",
      themeLight: "Terang",
      themeDark: "Gelap",
      languageSwitcherLabel: "Ganti bahasa",
      attributionPrefix: "Dibangun dengan",
      attributionBy: "oleh GLC Works",
    };
  }

  return {
    paletteTitle: "Quick Search",
    palettePlaceholder: "Search works, pages, guides, or troubleshooting…",
  };
}
