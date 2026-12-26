// Only the layout Caye has no component for.
export const styles = `
.mihon-stack { display: flex; flex-direction: column; gap: 20px; min-width: 0; }
.mihon-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.mihon-tools > [data-grow] { flex: 1 1 220px; min-width: 0; }
.mihon-settings { padding-inline-end: 12px; }
.mihon-header { position: sticky; top: 0; z-index: 20; padding-bottom: 12px; background: var(--card); }
.mihon-footer { position: sticky; bottom: 0; z-index: 20; padding: 12px 0; background: var(--card); }
.mihon-off > :is([data-slot="item-media"], [data-slot="item-content"]) { opacity: .55; }
.mihon-logo { display: grid; place-items: center; width: 40px; height: 40px; flex: none; overflow: hidden; border-radius: 10px; background: var(--muted); color: var(--muted-foreground); }
.mihon-logo img, .mihon-cover img { display: block; width: 100%; height: 100%; object-fit: cover; }
.mihon-cover { width: 48px; aspect-ratio: 2 / 3; flex: none; overflow: hidden; border-radius: 6px; background: var(--muted); }
@media (min-width: 640px) { [data-slot="title-match-dialog"]:has(.mihon-cover) { max-width: min(calc(100% - 2rem), 620px); } }
`
