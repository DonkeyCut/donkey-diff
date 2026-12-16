import { useMemo, type ComponentProps } from "react";
import { Streamdown, defaultRehypePlugins } from "streamdown";
import { delimiterFor, parseCsv } from "@/csv";
import type { FileContent } from "@/types";

const ROW_LIMIT = 5000;
export type PreviewKind = "markdown" | "csv";
export function previewKind(path: string | undefined): PreviewKind | undefined {
  if (!path) return;
  if (/\.(md|markdown|mdown|mkd)$/i.test(path)) return "markdown";
  if (/\.(csv|tsv)$/i.test(path)) return "csv";
}
// Streamdown blocks relative links unless they resolve against an origin. This
// placeholder lets repository-relative links through so they can be shown.
const ORIGIN = "https://repository.invalid";
const [harden, hardenOptions] = defaultRehypePlugins.harden as [
  never,
  Record<string, unknown>,
];
const rehypePlugins = [
  defaultRehypePlugins.raw,
  defaultRehypePlugins.sanitize,
  [harden, { ...hardenOptions, defaultOrigin: ORIGIN }],
] as ComponentProps<typeof Streamdown>["rehypePlugins"];
const shown = (href: string | undefined) =>
  href?.startsWith(ORIGIN) ? decodeURI(href.slice(ORIGIN.length + 1)) : href;
// The app cannot navigate to other files or sites, so links show their
// target on hover instead of opening. Fragment links are no exception: headings
// have no matching ids, and changing location.hash re-runs bridge pairing, so a
// "#token=…" link in a repository file could replace the session token.
const components: ComponentProps<typeof Streamdown>["components"] = {
  a: ({ href, children }) => (
    <span className="markdown-link" title={shown(href)}>
      {children}
    </span>
  ),
  img: ({ src, alt }) =>
    typeof src === "string" &&
    /^https:\/\//i.test(src) &&
    !src.startsWith(ORIGIN) ? (
      <img src={src} alt={alt || ""} loading="lazy" />
    ) : (
      <span
        className="markdown-image-placeholder"
        title={shown(typeof src === "string" ? src : undefined)}
      >
        {alt || "Image"}
      </span>
    ),
};
function CsvTable({ text, path }: { text: string; path: string }) {
  const { rows, truncated } = useMemo(
    () => parseCsv(text, delimiterFor(path), ROW_LIMIT + 1),
    [text, path],
  );
  if (!rows.length) return <p className="preview-note">This file is empty.</p>;
  const [header, ...body] = rows;
  const columns = Math.max(...rows.map((row) => row.length));
  const shown = body.slice(0, ROW_LIMIT);
  return (
    <>
      <div className="csv-preview">
        <table>
          <thead>
            <tr>
              <th className="csv-index" aria-label="Row" />
              {Array.from({ length: columns }, (_, column) => (
                <th key={column}>{header[column] ?? ""}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((row, index) => (
              <tr key={index}>
                <td className="csv-index">{index + 1}</td>
                {Array.from({ length: columns }, (_, column) => (
                  <td key={column}>{row[column] ?? ""}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="preview-note">
        {shown.length} row{shown.length === 1 ? "" : "s"}
        {truncated || body.length > ROW_LIMIT
          ? ` shown · the first ${ROW_LIMIT.toLocaleString()} rows`
          : ""}
      </p>
    </>
  );
}
/** The file rendered as a document or table rather than as a diff. */
export function FormattedPreview({
  content,
  kind,
}: {
  content: FileContent;
  kind: PreviewKind;
}) {
  // A deleted file has only its old side left to show.
  const deleted = !content.current && !!content.old;
  const text = deleted ? content.old : content.current;
  return (
    <section
      className="formatted-preview"
      aria-label={kind === "csv" ? "Table preview" : "Markdown preview"}
    >
      {deleted && <p className="preview-note">Showing the deleted version.</p>}
      {kind === "csv" ? (
        <CsvTable text={text} path={content.path} />
      ) : (
        <article className="markdown-preview">
          <Streamdown
            mode="static"
            components={components}
            rehypePlugins={rehypePlugins}
            controls={false}
            tableMaxHeight={0}
            codeBlockMaxHeight={0}
          >
            {text}
          </Streamdown>
        </article>
      )}
    </section>
  );
}
