import type { Commit } from "@/types";

type Lane = { hash: string; color: number };
export type GraphEdge = {
  from: number;
  to: number;
  color: number;
  half: "top" | "bottom";
};
export type GraphRow = {
  column: number;
  color: number;
  merge: boolean;
  edges: GraphEdge[];
};

/** Follow pending parents through a topologically ordered commit list. */
export function commitGraph(commits: Pick<Commit, "hash" | "parents">[]) {
  const lanes: (Lane | null)[] = [];
  let nextColor = 0;
  let columns = 1;
  const rows: GraphRow[] = commits.map((commit) => {
    let column = lanes.findIndex((lane) => lane?.hash === commit.hash);
    const edges: GraphEdge[] = [];
    lanes.forEach((lane, index) => {
      if (lane)
        edges.push({ from: index, to: index, color: lane.color, half: "top" });
    });
    if (column < 0) {
      column = lanes.indexOf(null);
      if (column < 0) column = lanes.length;
      lanes[column] = { hash: commit.hash, color: nextColor++ };
    }
    const color = lanes[column]!.color;
    lanes[column] = null;
    lanes.forEach((lane, index) => {
      if (lane)
        edges.push({
          from: index,
          to: index,
          color: lane.color,
          half: "bottom",
        });
    });
    const parents = [...new Set(commit.parents.split(/\s+/).filter(Boolean))];
    parents.forEach((hash, index) => {
      let target = lanes.findIndex((lane) => lane?.hash === hash);
      if (target < 0) {
        target = index === 0 ? column : lanes.indexOf(null);
        if (target < 0) target = lanes.length;
        lanes[target] = { hash, color: index === 0 ? color : nextColor++ };
      }
      edges.push({
        from: column,
        to: target,
        color: lanes[target]!.color,
        half: "bottom",
      });
    });
    columns = Math.max(columns, lanes.length, column + 1);
    while (lanes.length && lanes[lanes.length - 1] === null) lanes.pop();
    return { column, color, merge: parents.length > 1, edges };
  });
  return { rows, columns };
}

export type RefLabel = {
  kind: "head" | "branch" | "remote" | "tag";
  name: string;
  /** A remote branch at the same commit as the local branch of the same name. */
  synced?: boolean;
};

/** Split `git log --decorate=full` %D output into labels: HEAD's branch, other branches, remotes, tags. */
export function refLabels(refs: string): RefLabel[] {
  const labels: RefLabel[] = [];
  for (const part of refs.split(",").map((ref) => ref.trim())) {
    if (!part) continue;
    if (part === "HEAD") labels.push({ kind: "head", name: "HEAD" });
    else if (part.startsWith("HEAD -> "))
      labels.push({
        kind: "head",
        name: part.slice(8).replace(/^refs\/heads\//, ""),
      });
    else if (part.startsWith("tag: "))
      labels.push({
        kind: "tag",
        name: part.slice(5).replace(/^refs\/tags\//, ""),
      });
    else if (part.startsWith("refs/heads/"))
      labels.push({ kind: "branch", name: part.slice(11) });
    else if (part.startsWith("refs/remotes/")) {
      if (!part.endsWith("/HEAD"))
        labels.push({ kind: "remote", name: part.slice(13) });
    } else labels.push({ kind: "branch", name: part });
  }
  const local = new Set(
    labels
      .filter((l) => l.kind === "head" || l.kind === "branch")
      .map((l) => l.name),
  );
  const branchOf = (remote: RefLabel) =>
    remote.name.slice(remote.name.indexOf("/") + 1);
  for (const label of labels)
    if (label.kind === "remote") label.synced = local.has(branchOf(label));
  const order = { head: 0, branch: 1, remote: 2, tag: 3 };
  // A synced remote renders as an icon attached to the label after it, so it
  // must sit directly before its own local branch.
  return labels
    .filter((label) => !label.synced)
    .sort((a, b) => order[a.kind] - order[b.kind])
    .flatMap((label) =>
      label.kind === "head" || label.kind === "branch"
        ? [
            ...labels.filter((r) => r.synced && branchOf(r) === label.name),
            label,
          ]
        : [label],
    );
}
