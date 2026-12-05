import { describe, expect, it } from "vitest";
import { describePlace } from "@/lib/entry-place";

describe("place of an entry, as written in lists and on its page", () => {
  it("names the place, or the route from A to B", () => {
    expect(describePlace({ hasPointA: true, hasPointB: false, pointAName: "Fort-de-France", pointBName: null })).toEqual({ kind: "place", text: "Fort-de-France" });
    expect(describePlace({ hasPointA: true, hasPointB: true, pointAName: "Le Prêcheur", pointBName: "Anse Couleuvre" })).toEqual({
      kind: "route",
      text: "Le Prêcheur → Anse Couleuvre",
    });
  });

  it("says where to look when a point has no name", () => {
    expect(describePlace({ hasPointA: true, hasPointB: false, pointAName: "  ", pointBName: null })?.text).toBe("indiqué sur la carte");
    expect(describePlace({ hasPointA: true, hasPointB: true, pointAName: null, pointBName: "Anse Couleuvre" })?.text).toBe("point A → Anse Couleuvre");
  });

  it("gives nothing for a draft without a place", () => {
    expect(describePlace({ hasPointA: false, hasPointB: false, pointAName: null, pointBName: null })).toBeNull();
  });
});
