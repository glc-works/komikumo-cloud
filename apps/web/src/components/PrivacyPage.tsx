import type { Lang } from "../lib/i18n";
import {
  PRIVACY_EFFECTIVE_DATE,
  PRIVACY_INTRO,
  PRIVACY_SECTIONS,
  privacyText,
  READER_PRIVACY_URL,
} from "../lib/privacyPolicy";

interface PrivacyPageProps {
  lang: Lang;
}

export function PrivacyPage({ lang }: PrivacyPageProps) {
  const isId = lang === "id";
  return (
    <div className="page-stack">
      <section className="panel" id="privacy">
        <h1>{isId ? "Kebijakan Privasi Komikumo" : "Komikumo Privacy Policy"}</h1>
        <p className="muted">
          GLC Works · {isId ? "Berlaku" : "Effective"}: {PRIVACY_EFFECTIVE_DATE}
        </p>
        <p>
          {privacyText(PRIVACY_INTRO, lang)}{" "}
          <a href={READER_PRIVACY_URL}>
            {isId ? "Baca kebijakan web reader" : "Read the web reader policy"}
          </a>
        </p>
      </section>
      {PRIVACY_SECTIONS.map((section) => (
        <section className="panel" id={section.id} key={section.id}>
          <h2>{privacyText(section.title, lang)}</h2>
          {section.lead && (
            <p>
              <strong>{privacyText(section.lead, lang)}</strong>
            </p>
          )}
          {section.paragraphs.map((paragraph) => (
            <p key={paragraph.en}>{privacyText(paragraph, lang)}</p>
          ))}
          {section.points && (
            <ul>
              {section.points.map((point) => (
                <li key={point.label.en}>
                  <strong>{privacyText(point.label, lang)}:</strong> {privacyText(point.text, lang)}
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}
