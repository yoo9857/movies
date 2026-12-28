import { describe, expect, it } from "vitest";
import { listRows, mergeListed, sameFilm } from "../prisma/listed-films";

const page = (head: string[], ...rows: string[]) =>
  `<table class="wikitable"><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr>${rows.map((r) => `<tr>${r}</tr>`).join("")}</table>`;

describe("listRows", () => {
  it("carries a month and a day down the rows they span", () => {
    const html = page(
      ["Opening", "Title", "Director", "Cast", "Ref."],
      `<td rowspan="2"><b>J<br />A<br />N</b></td><td rowspan="2"><b>29</b></td><td><i>Kaiji 4</i></td><td>Toya Sato</td><td><a href="/wiki/Tatsuya_Fujiwara">Tatsuya Fujiwara</a>, Shinya Niiro</td><td><sup>[11]</sup></td>`,
      `<td><i>Akiramemasen!</i></td><td><a href="/wiki/Akiko_Ohku">Akiko Ōku</a></td><td></td><td></td>`,
    ).replace("<th>Opening</th>", '<th colspan="2">Opening</th>');
    const [a, b] = listRows("Japanese", html, 2027);
    expect(a).toMatchObject({ title: "Kaiji 4", day: "2027-01-29", countries: ["Japan"], directors: [{ name: "Toya Sato", article: null }] });
    expect(a.cast).toEqual([{ name: "Tatsuya Fujiwara", article: "Tatsuya Fujiwara" }, { name: "Shinya Niiro", article: null }]);
    expect(b).toMatchObject({ title: "Akiramemasen!", day: "2027-01-29", directors: [{ name: "Akiko Ōku", article: "Akiko Ohku" }] });
  });

  it("tells the director from the writers and the cast in one American column", () => {
    const html = page(
      ["Opening", "Title", "Production company", "Cast and crew", "Ref."],
      `<th>D<br />E<br />C</th><td>10</td><td><i><a href="/wiki/22_Jump_Street#Future">24 Jump Street</a></i></td><td>Columbia</td><td><a href="/wiki/Rodney_Rothman">Rodney Rothman</a> (director/screenplay); Meghan Malloy (screenplay); Jonah Hill, <a href="/wiki/Ice_Cube">Ice Cube</a></td><td></td>`,
    ).replace("<th>Opening</th>", '<th colspan="2">Opening</th>');
    const [film] = listRows("American", html, 2027);
    // A link into another film's page is not this film's article.
    expect(film).toMatchObject({ title: "24 Jump Street", article: null, day: "2027-12-10" });
    expect(film.directors.map((d) => d.name)).toEqual(["Rodney Rothman"]);
    expect(film.cast.map((c) => c.name)).toEqual(["Jonah Hill", "Ice Cube"]);
  });

  it("keeps a Spanish film's own title beside the English one", () => {
    const html = page(
      ["Release", "Title<br />(Domestic title)", "Cast and crew"],
      `<td>APRIL</td><td>16</td><td><i><a href="/wiki/Big_Game_Hunt_(film)">Big Game Hunt</a></i><div></div>(<i>Caza mayor</i>)</td><td>Director: <a href="/wiki/X">Daniel Sánchez Arévalo</a><div></div>Cast: Antonio de la Torre, Mariló Márquez</td>`,
    ).replace("<th>Release</th>", '<th colspan="2">Release</th>');
    const [film] = listRows("Spanish", html, 2027);
    expect(film).toMatchObject({ title: "Big Game Hunt", originalTitle: "Caza mayor", day: "2027-04-16", article: "Big Game Hunt (film)" });
    expect(film.directors.map((d) => d.name)).toEqual(["Daniel Sánchez Arévalo"]);
    expect(film.cast.map((c) => c.name)).toEqual(["Antonio de la Torre", "Mariló Márquez"]);
  });

  it("is not cut by the markup's own commas and semicolons", () => {
    const html = page(
      ["Release", "Title", "Cast and crew"],
      `<td>MAY</td><td>7</td><td><i><a href="/w/index.php?title=La_reina&amp;action=edit&amp;redlink=1">La reina</a></i><span style="font-size:85%;">&#160;&#91;<a href="https://es.wikipedia.org/wiki/La_reina">es</a>&#93;</span></td><td>Director: <a href="/w/index.php?title=Paula_Cons&amp;action=edit">Paula Cons</a><span style="font-size:85%;">&#160;&#91;<a href="https://es.wikipedia.org/wiki/Paula_Cons">es</a>&#93;</span><div style="clear:both;" class=""></div>Cast: <a href="/wiki/Mar%C3%ADa_L">María L</a> &amp; Ana B</td>`,
    ).replace("<th>Release</th>", '<th colspan="2">Release</th>');
    const [film] = listRows("Spanish", html, 2027);
    expect(film).toMatchObject({ title: "La reina", article: null, directors: [{ name: "Paula Cons", article: null }] });
    expect(film.cast).toEqual([{ name: "María L", article: "María L" }, { name: "Ana B", article: null }]);
  });

  it("reads a written date, and gives none where there is none", () => {
    const html = page(
      ["Title", "Country", "Director", "Release date"],
      `<td>Aibolit</td><td>Russia</td><td>Alexey Zamyslov</td><td>July 2, 2027 (France)<br />May 13, 2027 (Russia)</td>`,
      `<td>Bottanix</td><td>Canada<br />China</td><td>TBA</td><td>2027</td>`,
      `<td>Untitled film</td><td>India</td><td></td><td></td>`,
    );
    const films = listRows("animated feature", html, 2027);
    expect(films.map((f) => [f.title, f.day])).toEqual([["Aibolit", "2027-05-13"], ["Bottanix", null]]);
    expect(films[1]).toMatchObject({ countries: ["Canada", "People's Republic of China"], directors: [], genres: ["Animation"] });
  });

  it("skips a box-office table", () => {
    expect(listRows("Japanese", page(["Rank", "Title", "Gross"], "<td>1</td><td>Shrek 5</td><td>$1</td>"), 2027)).toEqual([]);
  });
});

describe("sameFilm", () => {
  it("sees through accents, punctuation and the other language's title", () => {
    expect(sameFilm({ title: "The Gate of Murder", director: "Kō Kanai" }, { title: "The Gate of Murder!", director: "Ko Kanai" })).toBe(true);
    expect(sameFilm({ title: "Caza mayor", director: null }, { title: "Big Game Hunt", originalTitle: "Caza mayor", director: "X Y" })).toBe(true);
  });
  it("knows one film by its director and its day, or by its name without The Movie", () => {
    const film = { title: "Zenbu of World", director: "Kazuyoshi Kumakiri", day: "2027-02-26" };
    expect(sameFilm(film, { title: "All of the World", director: "Kazuyoshi Kumakiri", day: "2027-02-26" })).toBe(true);
    expect(sameFilm({ ...film, day: "2027-01-01" }, { title: "All of the World", director: "Kazuyoshi Kumakiri", day: "2027-01-01" })).toBe(false);
    expect(sameFilm({ title: "Shirobako", director: "Atsuhiro Yamada" }, { title: "Shirobako: The Movie", director: "Atsuhiro Yamada" })).toBe(true);
    expect(sameFilm({ title: "Bluey", director: null }, { title: "The Bluey Movie", director: "Joe Brumm" })).toBe(false);
  });
  it("keeps two films that only share a name apart", () => {
    expect(sameFilm({ title: "Monster", director: "Vamshi Paidipally" }, { title: "Monster", director: "Hirokazu Kore-eda" })).toBe(false);
  });
});

describe("mergeListed", () => {
  it("joins one film from two lists", () => {
    const film = { title: "Ally", originalTitle: null, article: null, day: "2027-07-14", directors: [{ name: "Bong Joon-ho", article: null }], cast: [], countries: ["South Korea"], genres: ["Animation"], language: null };
    const [only, ...rest] = mergeListed([film, { ...film, originalTitle: "앨리", day: null, directors: [{ name: "Bong Joon Ho", article: null }], genres: [], countries: ["United Kingdom"] }]);
    expect(rest).toEqual([]);
    expect(only).toMatchObject({ day: "2027-07-14", originalTitle: "앨리", countries: ["South Korea", "United Kingdom"], genres: ["Animation"] });
  });
});
