// The signed-in area's banner: one card at the top of every page, a serif headline with one italic word, a line of
// body, one solid action and frosted chips. Pages change only the words and the actions.

export type BannerAction = { label: string; kind: string };

export function Banner({ before, italic, after = "", body, primary, chips = [] }: {
  before: string; italic: string; after?: string; body: string; primary: BannerAction; chips?: BannerAction[];
}) {
  return (
    <section className="app-banner">
      <div className="app-banner-glow" aria-hidden="true" />
      <div className="app-banner-text">
        <h1 className="app-banner-h">{before} <em>{italic}</em>{after}</h1>
        <p className="app-banner-body">{body}</p>
        <div className="app-banner-actions">
          <form action="/api/renders" method="post">
            <input type="hidden" name="kind" value={primary.kind} />
            <button type="submit" className="app-banner-primary">{primary.label}</button>
          </form>
          {chips.map((c) => (
            <form key={c.kind} action="/api/renders" method="post">
              <input type="hidden" name="kind" value={c.kind} />
              <button type="submit" className="app-banner-chip">{c.label}</button>
            </form>
          ))}
        </div>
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
