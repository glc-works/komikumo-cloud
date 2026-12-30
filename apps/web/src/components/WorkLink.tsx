import React from "react";

interface WorkLinkProps extends Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "href"> {
  workId: string;
  onOpen: () => void;
}

/**
 * A real link to a title, so crawlers can follow it and readers can open it in a new tab. A plain
 * click stays in the app.
 */
export function WorkLink({ workId, onOpen, ...rest }: WorkLinkProps) {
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
