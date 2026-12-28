import { describe, expect, it } from "vitest";
import { infobox, minutes, wikiNames } from "../prisma/infobox";

const article = `{{Short description|2027 film}}
{{Infobox film
| name           = Get Lite
| director       = [[Teyana Taylor]]<ref>{{cite web|title=a|b=c}}</ref>
| producer       = {{Plainlist|
* Teyana Taylor
* [[Storm Reid]]
}}
| starring       = {{ubl|[[Michael Ward (actor, born 1997)|Micheal Ward]]|{{nowrap|Meghan Malloy}}|{{ill|Ana B|es}}}}
| music          = <!-- TBA -->
| runtime        = 104 minutes
}}
'''Get Lite''' is a film.`;

describe("infobox", () => {
  it("splits the fields and not what is inside them", () => {
    const box = infobox(article);
    expect(box.get("director")).toBe("[[Teyana Taylor]]");
    expect(box.has("music")).toBe(false);
    expect(minutes(box.get("runtime"))).toBe(104);
    expect(infobox("no box here").size).toBe(0);
  });
});

describe("wikiNames", () => {
  it("reads both kinds of list, and which names are linked", () => {
    const box = infobox(article);
    expect(wikiNames(box.get("starring"))).toEqual([
      { name: "Micheal Ward", article: "Michael Ward (actor, born 1997)" },
      { name: "Meghan Malloy", article: null },
      { name: "Ana B", article: null },
    ]);
    expect(wikiNames(box.get("producer"))).toEqual([{ name: "Teyana Taylor", article: null }, { name: "Storm Reid", article: "Storm Reid" }]);
  });
  it("cuts at line breaks and commas, and drops what is not a name", () => {
    expect(wikiNames("[[A One]]<br />B Two, [[C Three]] (voice)").map((n) => n.name)).toEqual(["A One", "B Two", "C Three"]);
    expect(wikiNames("TBA")).toEqual([]);
    // A footnote is not part of the name, and two linked people are two people.
    expect(wikiNames('Jae Ho An{{efn|Credited as "Chief Director" ({{nihongo2|チーフディレクター}})}}<br>Kyung Won Choi').map((n) => n.name)).toEqual(["Jae Ho An", "Kyung Won Choi"]);
    expect(wikiNames("{{nihongo|Ai Ito|伊藤 愛|Itō Ai}}").map((n) => n.name)).toEqual(["Ai Ito"]);
    expect(wikiNames("[[A One]] and [[B Two]]")).toEqual([{ name: "A One", article: "A One" }, { name: "B Two", article: "B Two" }]);
    expect(wikiNames("[[Nicolas & Bruno]]")).toEqual([{ name: "Nicolas & Bruno", article: "Nicolas & Bruno" }]);
    expect(wikiNames(undefined)).toEqual([]);
  });
});
