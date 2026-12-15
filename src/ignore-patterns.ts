/** Escapes a literal path for a .gitignore line. */
export function escapeIgnore(value: string) {
  return value
    .replace(/[\\*?[\]!#]/g, "\\$&")
    .replace(/ +$/, (spaces) => spaces.replace(/ /g, "\\ "));
}
/**
 * The ways to ignore a changed path, most specific first: the path itself, its
 * extension, then each folder that contains it.
 */
export function ignoreOptions(path: string, folder: boolean) {
  const parts = path.split("/");
  const name = parts.at(-1) || path;
  const options: { label: string; pattern: string }[] = [
    {
      label: folder ? `'${path}/'` : `'${path}'`,
      pattern: `/${escapeIgnore(path)}${folder ? "/" : ""}`,
    },
  ];
  const extension = !folder && /^.+\.([^.]+)$/.exec(name)?.[1];
  if (extension)
    options.push({
      label: `All '*.${extension}' Files`,
      pattern: `*.${escapeIgnore(extension)}`,
    });
  for (let i = parts.length - 1; i > 0; i--) {
    const parent = parts.slice(0, i).join("/");
    options.push({
      label: `'${parent}/'`,
      pattern: `/${escapeIgnore(parent)}/`,
    });
  }
  return options;
}
