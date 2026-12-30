import React from "react";
import { isShowcaseWork } from "../lib/showcase";

interface WorkLinkProps extends Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "href"> {
  workId: string;
  onOpen: () => void;
}

/**
 * A real link to a title, so crawlers can follow it and readers can open it in a new tab. A plain
 * click stays in the app. The samples shown while the catalog can't be reached have no page to link to.
 */
export function WorkLink({ workId, onOpen, ...rest }: WorkLinkProps) {
  if (isShowcaseWork(workId)) {
    const { className, children } = rest;
    return (
      <button type="button" className={className} onClick={onOpen}>
        {children}
      </button>
    );
  }
  return (
    <a
      {...rest}
      href={`/work/${encodeURIComponent(workId)}`}
      onClick={(e) => {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        onOpen();
      }}
    />
  );
}
