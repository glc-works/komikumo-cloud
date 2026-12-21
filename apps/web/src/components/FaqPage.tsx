import {
  Accordion,
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
} from "@ui-sdk/react/accordion";
import { FAQ_ITEMS } from "../lib/faqData";
import type { Lang } from "../lib/i18n";
import { WEB_READER_URL } from "../lib/releases";

interface FaqPageProps {
  lang: Lang;
}

export function FaqPage({ lang }: FaqPageProps) {
  const isId = lang === "id";
  return (
    <section className="panel" id="faq">
      <p className="kicker">FREQUENTLY ASKED QUESTIONS &amp; COPYRIGHT POLICY</p>
      <h2>{isId ? "Pertanyaan yang Sering Diajukan" : "Frequently Asked Questions"}</h2>

      <Accordion
        multiple
        defaultValue={["name-origin", "side-by-side", "copyright-hosting"]}
        className="faq-list"
      >
        {FAQ_ITEMS.map((item) => (
          <AccordionItem key={item.id} value={item.id} className="faq-item">
            <AccordionHeader className="faq-header">
              <AccordionTrigger className={(s) => (s.open ? "faq-trigger open" : "faq-trigger")}>
                <span>{isId ? item.qId : item.qEn}</span>
                <span className="faq-chevron" aria-hidden="true">
                  +
                </span>
              </AccordionTrigger>
            </AccordionHeader>
            <AccordionPanel className="faq-panel">
              <p className="muted">{isId ? item.aId : item.aEn}</p>
            </AccordionPanel>
          </AccordionItem>
        ))}
      </Accordion>

      <div className="dl-actions" style={{ marginTop: "18px" }}>
        <a className="btn-primary" href={WEB_READER_URL} target="_blank" rel="noopener noreferrer">
          {isId
            ? "Buka Komikumo Web Reader (msync-app.glcode.id) ↗"
            : "Open Komikumo Web Reader (msync-app.glcode.id) ↗"}
        </a>
        <a
          className="btn-ghost"
          href="https://github.com/glc-works/komikumo-android/issues"
          target="_blank"
          rel="noopener noreferrer"
        >
          {isId ? "Laporkan Bug / DMCA di GitHub ↗" : "Report Issue / DMCA on GitHub ↗"}
        </a>
      </div>
    </section>
  );
}
