// The signed-in area's banner: one card at the top of every page, a serif headline with one italic word, a line of
// body, one solid action and frosted chips. Pages change only the words and the actions.

import { NewRender } from "./new-render";
import { MoreKinds } from "./more-kinds";

export type BannerAction = { label: string; kind: string };

// connect: his agent isn't connected yet, so that is the first button and making something himself comes after it.
export function Banner({ before, italic, after = "", body, primary, chips = [], connect = false }: {
  before: string; italic: string; after?: string; body: string; primary?: BannerAction; chips?: BannerAction[]; connect?: boolean;
}) {
  return (
    <section className="app-banner">
      <div className="app-banner-glow" aria-hidden="true" />
      <div className="app-banner-text">
        <h1 className="app-banner-h">{before} <em>{italic}</em>{after}</h1>
        <p className="app-banner-body">{body}</p>
        {primary && <div className="app-banner-actions">
          {connect && <a href="/connect" className="app-banner-primary">Connect your agent</a>}
          <NewRender kind={primary.kind} className={connect ? "app-banner-chip" : "app-banner-primary"}>{primary.label}</NewRender>
          {chips.map((c) => (
            <NewRender key={c.kind} kind={c.kind} className="app-banner-chip">{c.label}</NewRender>
          ))}
          <MoreKinds skip={[primary.kind, ...chips.map((c) => c.kind)]} />
        </div>}
      </div>
      {/* Show, don't describe: a design's boards and a doc, bleeding off the card's edge. */}
      <div className="app-banner-art" aria-hidden="true">
        <div className="mock mock-board"><i /><i /><i className="short" /><b /></div>
        <div className="mock mock-board mock-b2"><b className="tall" /><i /><i className="short" /></div>
        <div className="mock mock-doc"><i className="h" /><i /><i /><i className="short" /><i /><i className="short" /></div>
      </div>
    </section>
  );
}
