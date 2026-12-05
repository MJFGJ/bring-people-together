// Live-cursor presence for a single post, so a handful of teammates can see
// each other working on the same post at once (Figma-style).

export type PostitPresence = { id: string; name: string; color: string };

// Which post + step of the post flow (Photos/Edit/Details/Review) a client is
// looking at, so cursors only surface to teammates on that same screen.
export type PostitLocation = { postId: string; step: number } | null;

export type PostitClientMessage =
  | { type: "join"; name: string; color: string }
  | { type: "cursor"; x: number; y: number; location: PostitLocation };

export type PostitCursorMessage = {
  type: "cursor";
  playerId: string;
  x: number;
  y: number;
  color: string;
  name: string;
  location: PostitLocation;
};

export type PostitServerMessage = { type: "presence"; players: PostitPresence[] } | PostitCursorMessage;
