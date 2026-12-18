import INFINITE_POIS from "./fortnite-infinite-pois.json" with { type: "json" };
import OASIS_POIS from "./reload-oasis-pois.json" with { type: "json" };
import { MAP as INFINITE_GEO, metresPerPx, type MapGeo, type Pt } from "./model.ts";

/** A named location, in game world units (1 unit = 1 cm). h: terrain height in metres, when the map has terrain. */
export type Poi = { name: string; x: number; y: number; h?: number };

/** Everything the calculator needs to run on one map. Physics is shared: it's the same game on every map. */
export type CalcMap = {
  slug: string;
  name: string;
  mode: string;
  season: string;
  image: string; // full-size map, `geo.size` px square
  imageSmall: string; // 1200 px version, shown first while the full one loads
  geo: MapGeo;
  terrain?: string; // height grid (src/lib/terrain.ts). Without it, every height is an estimate
  pois: Poi[];
  example: { a: Pt; b: Pt; spots: string[] }; // "Show me an example": a bus route and up to 4 named spots
  groundGuess?: number; // without terrain: the height every spot is assumed to be, until the player sets it
  credit?: { text: string; href: string }; // the map image's source, when it isn't the game's own
};

export type GameMap = (CalcMap & { status: "live" }) | { slug: string; status: "next"; name: string; mode: string };

export const INFINITE: CalcMap = {
  slug: "fortnite-infinite", name: "Fortnite Infinite", mode: "Battle Royale", season: "Season 1",
  image: "/maps/fortnite-infinite-winterfest.webp", imageSmall: "/maps/fortnite-infinite-winterfest-1200.webp", geo: INFINITE_GEO,
  terrain: "/maps/fortnite-infinite-height.png", pois: INFINITE_POIS,
  example: { a: { x: 1720, y: 170 }, b: { x: 180, y: 1830 }, spots: ["Rifted Relics", "Pitcher's Pit", "Hungry Heights", "Burdies"] },
};

/**
 * Reload Oasis: the map for Qualifier 1 of the 2027 Fortnite Reload Championship (Jan 16-31, 2027), the road to
 * EWC 2027. Reload uses Battle Royale's skydive and glider since v41.00, so the physics is shared.
 * - Image: the Fortnite Wiki's 2048 px render (fortnite.weirdgloop.org, CC BY-NC-SA): credited in the calculator.
 * - Scale: no published world coordinates, so it comes from the minimap. The minimap is drawn at a fixed zoom
 *   (2.067 m per minimap px on Infinite), and Oasis minimaps match this image at 0.695 minimap px per image px, so
 *   1.4995 m per image px. That assumes Reload's minimap zoom matches Battle Royale's, so the
 *   scale carries a 2% error into confidence until the bus confirms it: at 75.0 m/s it should cross at 50.0 px/s.
 *   The world origin is put at the image centre: only distances matter, not where the world's 0 is.
 * - Named locations: placed by hand from the Fortnite Wiki's descriptions and neighbour relations (weirdgloop
 *   /w/Oasis and each location's page). The Sunburnt Shafts page has its relation to Twisted Trailers reversed; the
 *   map (trailers in a fenced camp on the west coast, mine shacks to the south-east) follows the Twisted Trailers page.
 * - No terrain yet: every height is an estimate, and confidence says so.
 */
const OASIS_SCALE = 1 / (metresPerPx(INFINITE_GEO) * (0.71 / 0.695) * 100); // 0.71: Infinite minimap px per map px
export const OASIS: CalcMap = {
  slug: "reload-oasis", name: "Reload Oasis", mode: "Reload", season: "Reload Championship",
  image: "/maps/reload-oasis.webp", imageSmall: "/maps/reload-oasis-1200.webp",
  geo: { size: 2048, sx: OASIS_SCALE, ox: 1024, sy: OASIS_SCALE, oy: 1024, scaleError: 0.02 },
  pois: OASIS_POIS, groundGuess: 20,
  example: { a: { x: 560, y: 470 }, b: { x: 1650, y: 1880 }, spots: ["Paradise Palms", "Lizard Links", "Fossil Fields", "Shady Springs"] },
  credit: { text: "Fortnite Wiki (fortnite.weirdgloop.org), CC BY-NC-SA", href: "https://fortnite.weirdgloop.org/w/Oasis" },
};

export const MAPS: GameMap[] = [
  { ...INFINITE, status: "live" },
  { ...OASIS, status: "live" },
];

export const liveMap = (slug: string): CalcMap | undefined => {
  const m = MAPS.find((x) => x.slug === slug);
  return m && m.status === "live" ? m : undefined;
};
