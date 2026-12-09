"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { usePartySocket } from "partysocket/react";
import styles from "./postit.module.css";
import type { PostitLocation, PostitServerMessage } from "@/lib/postitRealtimeTypes";
import { PROFILE_COLORS, inkOn } from "@/lib/colorUtils";
import { ConnectInstagram, EditStep, EditedPhoto, FeedPlanner, Logo, PhotoStrip, PublishModal, resolveRatio, type FeedTile, type PhotoEdit, type RatioMode } from "./insync";

type Role = "admin" | "member";

interface Person {
  id: string;
  name: string;
  first: string;
  email: string;
  username: string;
  color: string;
  fg: string;
}

const PEOPLE: Person[] = [
  { id: "maya", name: "Maya Chen", first: "Maya", email: "maya@crew.co", username: "@maya.chen", color: PROFILE_COLORS[0], fg: inkOn(PROFILE_COLORS[0]) },
  { id: "jordan", name: "Jordan Reyes", first: "Jordan", email: "jordan@crew.co", username: "@jordan.reyes", color: PROFILE_COLORS[4], fg: inkOn(PROFILE_COLORS[4]) },
  { id: "sam", name: "Sam Okafor", first: "Sam", email: "sam@crew.co", username: "@sam.okafor", color: PROFILE_COLORS[2], fg: inkOn(PROFILE_COLORS[2]) },
  { id: "lena", name: "Lena Park", first: "Lena", email: "lena@crew.co", username: "@lena.park", color: PROFILE_COLORS[1], fg: inkOn(PROFILE_COLORS[1]) },
  { id: "theo", name: "Theo Brooks", first: "Theo", email: "theo@crew.co", username: "@theo.brooks", color: PROFILE_COLORS[7], fg: inkOn(PROFILE_COLORS[7]) },
];

const byId = (id: string) => PEOPLE.find((p) => p.id === id)!;
const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .map((s) => s[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

function hashColor(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return PROFILE_COLORS[h % PROFILE_COLORS.length];
}

function formatToday(): string {
  return new Date().toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function timeAgo(ts: number): string {
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 5) return "just now";
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}

interface Photo {
  id: string;
  name: string;
  url: string | null;
  tone: number;
  uploadedBy: string;
  at: number;
  folderId: string | null;
}

type Vote = "up" | "down";

type TagSpot = { photoId: string; x: number; y: number };

interface Draft {
  slideIds: string[];
  caption: string;
  votes: Record<string, Record<string, Vote>>;
  location?: string;
  hideLikeCount?: boolean;
  commentsOff?: boolean;
  instagramAccountId?: string | null;
  audio?: string;
  /** 30-second song preview (Apple Music) and its cover art, set when a song is picked from search */
  audioPreview?: string;
  audioArt?: string;
  taggedPeople?: string[];
  /** where each tagged person was tagged on the photos, as fractions of the photo */
  tagSpots?: Record<string, TagSpot>;
  taggedProducts?: string[];
  aiLabel?: boolean;
  audience?: "everyone" | "close";
  shareFacebook?: boolean;
  shareThreads?: boolean;
  collaborators?: string[];
  // InSync editing: one size for the whole carousel (or "mix"), plus per-photo crop, filter and adjustments.
  ratio?: RatioMode;
  edits?: Record<string, PhotoEdit>;
}

interface PostCard {
  id: string;
  name: string;
  date: string;
  folderId: string;
  drafts: number;
  ready: number;
  pending: number;
  draft: Draft;
  posted: boolean;
  postedAt: number | null;
  scheduledFor: number | null;
}

function groupMediaPool(group: Group): Photo[] {
  return [...group.media].sort((a, b) => b.at - a.at);
}

interface Member {
  id: string;
  name: string;
  email: string;
  username: string;
  role: Role;
  color: string;
  fg: string;
}

function memberFromPerson(id: string, role: Role): Member {
  const p = byId(id);
  return { id: p.id, name: p.name, email: p.email, username: p.username, role, color: p.color, fg: p.fg };
}

function isValidIdentifier(s: string): boolean {
  const t = s.trim();
  if (!t) return false;
  if (t.startsWith("@")) return t.length > 1;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t);
}

function nameFromIdentifier(identifier: string): string {
  const t = identifier.trim();
  const local = t.startsWith("@") ? t.slice(1) : t.split("@")[0];
  const spaced = local.replace(/[._-]+/g, " ").trim();
  return spaced ? spaced.replace(/\b\w/g, (c) => c.toUpperCase()) : t;
}

function makeMember(identifier: string, role: Role): Member {
  const t = identifier.trim();
  const isUsername = t.startsWith("@");
  const id = `${slugify(t)}-${Math.random().toString(36).slice(2, 7)}`;
  return {
    id,
    name: nameFromIdentifier(t),
    email: isUsername ? "" : t,
    username: isUsername ? t : "",
    role,
    color: hashColor(t),
    fg: "#fff",
  };
}

function findKnownContact(identifier: string, contacts: Member[]): Member | undefined {
  const t = identifier.trim().toLowerCase();
  if (!t) return undefined;
  const bare = t.replace(/^@/, "");
  return contacts.find((c) => (c.email && c.email.toLowerCase() === t) || (c.username && c.username.toLowerCase().replace(/^@/, "") === bare));
}

interface ChatMessage {
  id: string;
  at: number;
  authorId: string;
  authorName: string;
  color: string;
  fg: string;
  text: string;
  /** a poll, like iMessage's: anyone can vote (one choice each) or add a choice */
  poll?: { options: PollOption[] };
  pinned?: boolean;
}

interface PollOption {
  id: string;
  text: string;
  /** ids of the people who picked this choice */
  votes: string[];
}

type PollOp = { kind: "create"; question: string; options: string[] } | { kind: "vote"; msgId: string; optionId: string } | { kind: "addChoice"; msgId: string; text: string };

interface ActivityItem {
  id: string;
  at: number;
  actorName: string;
  color: string;
  fg: string;
  verb: string;
  target?: string;
  icon: keyof typeof ICON_PATHS;
}

interface InstagramAccount {
  id: string;
  handle: string;
}

interface MediaFolder {
  id: string;
  name: string;
}

interface GroupInvite {
  id: string;
  identifier: string; // email or @username of the person invited
  role: Role;
  invitedById: string;
  invitedByName: string;
  at: number;
}

function inviteKey(s: string): string {
  return s.trim().toLowerCase().replace(/^@/, "");
}

function inviteMatchesUser(invite: GroupInvite, user: { email: string; username: string }): boolean {
  const k = inviteKey(invite.identifier);
  return !!k && (k === inviteKey(user.email) || k === inviteKey(user.username));
}

function isInMembers(identifier: string, members: Member[]): boolean {
  const k = inviteKey(identifier);
  return members.some((m) => (m.email && inviteKey(m.email) === k) || (m.username && inviteKey(m.username) === k));
}

interface Group {
  id: string;
  name: string;
  color: string;
  members: Member[];
  instagramAccounts: InstagramAccount[];
  media: Photo[];
  folders: MediaFolder[];
  posts: PostCard[];
  chat: ChatMessage[];
  // Groups created after invites were added are private: only members and
  // people with a pending invite can see them. Older/demo groups stay open.
  inviteOnly?: boolean;
  invites?: GroupInvite[];
  activity: ActivityItem[];
  // Lets anyone skip the invite flow and join directly for testing. Optional
  // because groups synced from before this existed won't have one.
  code?: string;
  // Posting order the team planned in the feed preview (post ids, first to go out first).
  feedOrder?: string[];
  // Older posts already on the account, so the feed preview has a real-looking grid.
  feedHistory?: { id: string; name: string; url: string | null; tone: number; count: number; edit?: PhotoEdit }[];
  // Stamped by commitGroups whenever this group's data actually changes, so the
  // party server can merge concurrent edits instead of one clobbering another.
  // Optional because groups synced from before this existed won't have one.
  updatedAt?: number;
}

const ROOM_CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function generateRoomCode(existing: Group[]): string {
  const used = new Set(existing.map((g) => g.code).filter(Boolean));
  let code: string;
  do {
    code = Array.from({ length: 6 }, () => ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)]).join("");
  } while (used.has(code));
  return code;
}

function formatRoomCode(code: string): string {
  return `${code.slice(0, 3)} ${code.slice(3)}`;
}

function normalizeRoomCode(s: string): string {
  return s.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function canSeeGroup(group: Group, user: CurrentUser): boolean {
  return !group.inviteOnly || isMasterAdmin(user) || group.members.some((m) => m.id === user.id);
}

function primaryHandle(group: Group): string {
  return group.instagramAccounts[0]?.handle ?? "Not linked";
}

function mediaOrigin(): string {
  const host = process.env.NEXT_PUBLIC_PARTYKIT_HOST ?? "localhost:8788";
  const isLocal = host.startsWith("localhost") || host.startsWith("127.0.0.1");
  return `${isLocal ? "http" : "https"}://${host}`;
}

// Uploads a compressed photo to the Worker's R2-backed /upload route and
// returns the short /media/<key> URL it's stored under, so the synced group
// snapshot only ever carries a tiny string per photo instead of its bytes.
async function uploadPhotoBlob(blob: Blob): Promise<string> {
  const res = await fetch(`${mediaOrigin()}/upload`, {
    method: "POST",
    headers: { "content-type": blob.type || "image/jpeg" },
    body: blob,
  });
  if (!res.ok) throw new Error("Upload failed");
  const data: { url: string } = await res.json();
  return `${mediaOrigin()}${data.url}`;
}

// Shrinks an uploaded image, then uploads it so every viewer (not just the
// tab that picked the file) can load it — a URL.createObjectURL blob URL
// only ever resolves inside the tab that created it.
function compressImageFile(file: File, maxDim = 1024, quality = 0.6): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        reject(new Error("Canvas 2D not supported"));
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error("Could not encode image"));
            return;
          }
          uploadPhotoBlob(blob).then(resolve, reject);
        },
        "image/jpeg",
        quality
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Could not read image"));
    };
    img.src = objectUrl;
  });
}

function makeSeedPhotos(count: number, members: string[], startAgoMin: number, folderId: string | null = null): Photo[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `seed-${startAgoMin}-${i}`,
    name: `IMG_${1000 + i}.jpg`,
    url: null,
    tone: (i * 37 + 20) % 80 + 10,
    uploadedBy: members.length ? byId(members[i % members.length]).name : "Team",
    at: Date.now() - (startAgoMin - i) * 60000,
    folderId,
  }));
}

const GROUP_COLORS = PROFILE_COLORS;

// A synced snapshot could come from a stale client, a bad write, or just not
// exist yet — rather than trust it blindly (and crash every viewer on one bad
// write, since there's no schema enforcement on the shared store), check it
// looks like real Group data before adopting it. An invalid snapshot is
// treated the same as "nothing synced yet," so the next client to connect
// reseeds the room with good data.
function isValidGroupsSnapshot(data: unknown): data is Group[] {
  return (
    Array.isArray(data) &&
    data.every(
      (g) =>
        g &&
        typeof g === "object" &&
        typeof g.id === "string" &&
        typeof g.name === "string" &&
        Array.isArray(g.members) &&
        Array.isArray(g.posts) &&
        Array.isArray(g.media) &&
        Array.isArray(g.folders) &&
        Array.isArray(g.instagramAccounts)
    )
  );
}

function makeInitialGroups(): Group[] {
  const shootBy = ["jordan", "jordan", "jordan", "sam", "jordan", "maya", "lena", "theo", "jordan", "sam", "lena", "jordan", "sam"];
  const lookbookPhotos: Photo[] = makeSeedPhotos(13, ["jordan"], 70, "folder-p1").map((p, i) => ({
    ...p,
    name: `IMG_${4101 + i}.jpg`,
    url: `/insync/shoot/${String(i + 1).padStart(2, "0")}.jpg`,
    uploadedBy: byId(shootBy[i]).name,
  }));
  const lp = (i: number) => lookbookPhotos[i].id;
  const cafePhotos = makeSeedPhotos(9, ["maya", "sam"], 48, "folder-p2");
  const btsPhotos = makeSeedPhotos(6, ["sam", "lena", "jordan"], 30, "folder-p3");
  const usedSeedCodes = new Set<string>();
  const nextSeedCode = () => {
    let code = generateRoomCode([]);
    while (usedSeedCodes.has(code)) code = generateRoomCode([]);
    usedSeedCodes.add(code);
    return code;
  };
  return [
    {
      id: "ribbonclub",
      name: "Ribbon Club",
      color: PROFILE_COLORS[3],
      code: nextSeedCode(),
      members: [memberFromPerson("jordan", "admin"), memberFromPerson("lena", "member"), memberFromPerson("maya", "member"), memberFromPerson("sam", "member"), memberFromPerson("theo", "member")],
      instagramAccounts: [{ id: "ig-ribbonclub", handle: "@ribbonclub" }],
      media: lookbookPhotos,
      folders: [
        { id: "folder-p1", name: "Lookbook Shoot" },
        { id: "folder-p1b", name: "Model Spotlight" },
        { id: "folder-p1c", name: "Holiday Teaser" },
        { id: "folder-p1d", name: "Behind the Scenes" },
      ],
      feedOrder: ["p1c", "p1", "p1b"],
      feedHistory: [
        { id: "h1", name: "Pink room preview", url: lookbookPhotos[9].url, tone: 40, count: 3, edit: { filter: "Juno", x: 50, y: 40 } },
        { id: "h2", name: "Rosette detail", url: lookbookPhotos[12].url, tone: 40, count: 1, edit: { filter: "Clarendon", x: 50, y: 35, zoom: 1.4 } },
        { id: "h3", name: "Mirror check", url: lookbookPhotos[2].url, tone: 40, count: 1, edit: { filter: "Moon", x: 60, y: 30 } },
        { id: "h4", name: "Casting day", url: null, tone: 30, count: 4 },
        { id: "h5", name: "Studio set", url: null, tone: 55, count: 1 },
        { id: "h6", name: "Swatches", url: null, tone: 70, count: 2 },
        { id: "h7", name: "Fall drop", url: null, tone: 20, count: 1 },
        { id: "h8", name: "Launch party", url: null, tone: 45, count: 3 },
        { id: "h9", name: "Team photo", url: null, tone: 60, count: 1 },
      ],
      posts: [
        {
          id: "p1",
          name: "Lookbook Shoot",
          date: "Shot Nov 8",
          folderId: "folder-p1",
          drafts: 3,
          ready: 1,
          pending: 2,
          draft: {
            slideIds: [lp(0), lp(7), lp(2), lp(3), lp(5)],
            caption: "Pink room, five looks. Every ruffle and rosette is made by hand. #RibbonClub",
            votes: {
              [lp(0)]: { jordan: "up", maya: "up", lena: "up", theo: "up" },
              [lp(7)]: { sam: "up", maya: "up", theo: "up" },
              [lp(2)]: { jordan: "up", lena: "up" },
              [lp(3)]: { jordan: "up", maya: "down" },
              [lp(5)]: { theo: "up" },
            },
            ratio: "4:5",
            edits: { [lp(0)]: { filter: "Clarendon", strength: 60 }, [lp(7)]: { y: 30 } },
          },
          posted: false,
          postedAt: null,
          scheduledFor: null,
        },
        {
          id: "p1b",
          name: "Model Spotlight",
          date: "Shot Nov 8",
          folderId: "folder-p1b",
          drafts: 1,
          ready: 0,
          pending: 1,
          draft: {
            slideIds: [lp(1), lp(10), lp(6)],
            caption: "Three looks, one afternoon.",
            votes: { [lp(1)]: { lena: "up", sam: "up" }, [lp(10)]: { lena: "up" }, [lp(6)]: {} },
            ratio: "mix",
            edits: { [lp(1)]: { ratio: "4:5" }, [lp(10)]: { ratio: "1:1" }, [lp(6)]: { ratio: "16:9" } },
          },
          posted: false,
          postedAt: null,
          scheduledFor: null,
        },
        {
          id: "p1c",
          name: "Holiday Teaser",
          date: "Added Nov 20",
          folderId: "folder-p1c",
          drafts: 1,
          ready: 1,
          pending: 0,
          draft: {
            slideIds: [lp(4)],
            caption: "Something pink is coming. 12.10",
            votes: { [lp(4)]: { jordan: "up", maya: "up", lena: "up", theo: "up" } },
            ratio: "4:5",
            edits: { [lp(4)]: { filter: "Gingham", strength: 80 } },
          },
          posted: false,
          postedAt: null,
          scheduledFor: null,
        },
        {
          id: "p1d",
          name: "Behind the Scenes",
          date: "Shot Nov 8",
          folderId: "folder-p1d",
          drafts: 1,
          ready: 1,
          pending: 0,
          draft: {
            slideIds: [lp(11), lp(8)],
            caption: "Makeup check before the first look.",
            votes: { [lp(11)]: { jordan: "up", maya: "up", lena: "up" }, [lp(8)]: { jordan: "up", maya: "up", sam: "up" } },
            ratio: "4:5",
          },
          posted: true,
          postedAt: Date.now() - 3 * 24 * 60 * 60000,
          scheduledFor: null,
        },
      ],
      chat: [
        { id: "c1", at: Date.now() - 55 * 60000, authorId: "jordan", authorName: "Jordan Reyes", color: byId("jordan").color, fg: byId("jordan").fg, text: "Just uploaded the lookbook shots, can everyone take a look?" },
        { id: "c2", at: Date.now() - 50 * 60000, authorId: "maya", authorName: "Maya Chen", color: byId("maya").color, fg: byId("maya").fg, text: "On it! The rooftop ones are 🔥" },
        { id: "c3", at: Date.now() - 40 * 60000, authorId: "lena", authorName: "Lena Park", color: byId("lena").color, fg: byId("lena").fg, text: "Can we use the one with the red jacket as the cover?" },
      ],
      activity: [
        { id: "a1", at: Date.now() - 55 * 60000, actorName: "Jordan Reyes", color: byId("jordan").color, fg: byId("jordan").fg, verb: "added 13 photos to", target: "Lookbook Shoot", icon: "image" },
        { id: "a2", at: Date.now() - 95 * 60000, actorName: "Maya Chen", color: byId("maya").color, fg: byId("maya").fg, verb: "created the post", target: "Lookbook Shoot", icon: "folder" },
      ],
    },
    {
      id: "riverfront",
      name: "Riverfront Café",
      color: PROFILE_COLORS[5],
      code: nextSeedCode(),
      members: [memberFromPerson("maya", "admin"), memberFromPerson("sam", "member")],
      instagramAccounts: [{ id: "ig-riverfront", handle: "@riverfrontcafe" }],
      media: cafePhotos,
      folders: [{ id: "folder-p2", name: "Café Opening" }],
      posts: [
        {
          id: "p2",
          name: "Café Opening",
          date: "Shot Nov 2",
          folderId: "folder-p2",
          drafts: 1,
          ready: 1,
          pending: 0,
          draft: { slideIds: [cafePhotos[1].id], caption: "We're open! First latte is on us this weekend.", votes: { [cafePhotos[1].id]: { maya: "up", sam: "up" } } },
          posted: true,
          postedAt: Date.now() - 2 * 24 * 60 * 60000,
          scheduledFor: null,
        },
      ],
      chat: [
        { id: "c1", at: Date.now() - 3 * 24 * 60 * 60000, authorId: "sam", authorName: "Sam Okafor", color: byId("sam").color, fg: byId("sam").fg, text: "Got some great shots from the opening, uploading now." },
        { id: "c2", at: Date.now() - 2 * 24 * 60 * 60000 - 30 * 60000, authorId: "maya", authorName: "Maya Chen", color: byId("maya").color, fg: byId("maya").fg, text: "Perfect, let's post the espresso shot this weekend." },
      ],
      activity: [
        { id: "a1", at: Date.now() - 2 * 24 * 60 * 60000, actorName: "Maya Chen", color: byId("maya").color, fg: byId("maya").fg, verb: "marked Café Opening as posted", icon: "check" },
        { id: "a2", at: Date.now() - 3 * 24 * 60 * 60000, actorName: "Sam Okafor", color: byId("sam").color, fg: byId("sam").fg, verb: "added 9 photos to", target: "Café Opening", icon: "image" },
        { id: "a3", at: Date.now() - 3 * 24 * 60 * 60000 - 40 * 60000, actorName: "Maya Chen", color: byId("maya").color, fg: byId("maya").fg, verb: "created the post", target: "Café Opening", icon: "folder" },
      ],
    },
    {
      id: "studio",
      name: "Postit Studio",
      color: PROFILE_COLORS[6],
      code: nextSeedCode(),
      members: [memberFromPerson("sam", "admin"), memberFromPerson("lena", "member"), memberFromPerson("jordan", "member"), memberFromPerson("theo", "member")],
      instagramAccounts: [],
      media: btsPhotos,
      folders: [{ id: "folder-p3", name: "Studio BTS" }],
      posts: [
        {
          id: "p3",
          name: "Studio BTS",
          date: "Ongoing",
          folderId: "folder-p3",
          drafts: 0,
          ready: 0,
          pending: 0,
          draft: { slideIds: [], caption: "", votes: {} },
          posted: false,
          postedAt: null,
          scheduledFor: null,
        },
      ],
      chat: [],
      activity: [{ id: "a1", at: Date.now() - 20 * 60000, actorName: "Sam Okafor", color: byId("sam").color, fg: byId("sam").fg, verb: "created the post", target: "Studio BTS", icon: "folder" }],
    },
  ];
}

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "") || "item";

const normalizeHandle = (s: string) => {
  const trimmed = s.trim().replace(/^@/, "");
  return trimmed ? `@${trimmed}` : "";
};

// Testing backdoor: signing up with the username "AAdmin" grants admin
// rights in every group, so testers don't have to be invited as an admin
// everywhere just to try admin-only controls like deleting.
function isMasterAdmin(user: CurrentUser): boolean {
  return user.username.replace(/^@/, "").toLowerCase() === "aadmin";
}

const ICON_PATHS = {
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  mail: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
  chev: '<path d="m6 9 6 6 6-6"/>',
  back: '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  layers: '<path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
  chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  sliders: '<line x1="4" x2="4" y1="21" y2="14"/><line x1="4" x2="4" y1="10" y2="3"/><line x1="12" x2="12" y1="21" y2="12"/><line x1="12" x2="12" y1="8" y2="3"/><line x1="20" x2="20" y1="21" y2="16"/><line x1="20" x2="20" y1="12" y2="3"/><line x1="2" x2="6" y1="14" y2="14"/><line x1="10" x2="14" y1="8" y2="8"/><line x1="18" x2="22" y1="16" y2="16"/>',
  image: '<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21"/>',
  heart: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
  comment: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
  send: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  quote: '<path d="M16 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z"/><path d="M5 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  l: '<path d="m15 18-6-6 6-6"/>',
  r: '<path d="m9 18 6-6-6-6"/>',
  up: '<path d="M7 10v12"/><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/>',
  down: '<path d="M17 14V2"/><path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z"/>',
  instagram: '<rect width="20" height="20" x="2" y="2" rx="5" ry="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><line x1="17.5" x2="17.51" y1="6.5" y2="6.5"/>',
  cursor: '<path d="M4 4l7.07 17 2.51-7.39L21 11.07z"/>',
  music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  bag: '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/>',
  pin: '<path d="M20 10c0 4.99-5.54 10.19-7.4 11.8a1 1 0 0 1-1.2 0C9.54 20.19 4 14.99 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>',
  sparkle: '<path d="M12 3l1.9 5.6 5.6 1.9-5.6 1.9L12 18l-1.9-5.6-5.6-1.9 5.6-1.9Z"/><path d="M19 17v4"/><path d="M17 19h4"/>',
  eye: '<path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0"/><circle cx="12" cy="12" r="3"/>',
  share: '<path d="M7 17 17 7"/><path d="M7 7h10v10"/>',
  dots: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
  key: '<path d="m15.5 7.5 2.3 2.3a1 1 0 0 0 1.4 0l2.1-2.1a1 1 0 0 0 0-1.4L19 4"/><path d="m21 2-9.6 9.6"/><circle cx="7.5" cy="15.5" r="5.5"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>',
  pause: '<path d="M8.5 5.5v13"/><path d="M15.5 5.5v13"/>',
  poll: '<path d="M10 6h10"/><path d="M10 12h10"/><path d="M10 18h10"/><circle cx="5" cy="6" r="1.6"/><circle cx="5" cy="12" r="1.6"/><circle cx="5" cy="18" r="1.6"/>',
  edit: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/>',
  grid: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/><path d="M9 3v18"/><path d="M15 3v18"/>',
} as const;

function Icon({ name, size = 16 }: { name: keyof typeof ICON_PATHS; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: ICON_PATHS[name] }}
    />
  );
}

function Avatar({ name, color, fg = "#fff", size }: { name: string; color: string; fg?: string; size?: "sm" | "lg" | "xl" }) {
  const cls =
    size === "xl" ? `${styles.av} ${styles.avXl}` : size === "lg" ? `${styles.av} ${styles.avLg}` : size === "sm" ? `${styles.av} ${styles.avSm}` : styles.av;
  void fg;
  const style = { "--c": color, "--cf": inkOn(color) } as CSSProperties;
  return (
    <span className={cls} style={style} title={name}>
      {initials(name)}
    </span>
  );
}

function Dot({ color }: { color: string }) {
  return <i className={styles.dot} style={{ "--c": color } as CSSProperties} />;
}

function PhotoThumb({ photo }: { photo: Photo | null }) {
  if (photo?.url) {
    return <span className={styles.ph} style={{ backgroundImage: `url(${photo.url})`, backgroundSize: "cover", backgroundPosition: "center" }} />;
  }
  return (
    <span className={styles.ph} style={{ "--t": photo?.tone ?? 40 } as CSSProperties}>
      <Icon name="image" size={18} />
    </span>
  );
}

interface Toast {
  id: number;
  text: string;
}

interface CurrentUser {
  id: string;
  name: string;
  email: string;
  username: string;
  instagram?: string;
  color: string;
}

type Stage = "signup" | "connectInstagram" | "groups" | "app";
type Screen = "posts" | "post" | "posted" | "media" | "activity";

let toastId = 0;

export default function PostitPage() {
  const [stage, setStage] = useState<Stage>("signup");
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [groups, setGroups] = useState<Group[]>(makeInitialGroups);
  const receivedDirectorySync = useRef(false);
  const receivedGroupSync = useRef(false);
  // Mirrors `groups` synchronously (unlike React state, which only updates on
  // the next render) so that several updateGroup calls made back-to-back
  // within one handler each build on the last instead of clobbering it.
  const groupsRef = useRef(groups);
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);

  useEffect(() => {
    receivedGroupSync.current = false;
  }, [activeGroupId]);

  // Everything except `media` (the only field that can carry large inline
  // image data) is cheap, so it always lives in this one shared "directory"
  // room — the group list, membership, invites, posts, chat, activity. Each
  // group's `media` instead lives in its own Durable Object room (below),
  // isolating one group's photo load from every other group's.
  const directorySocket = usePartySocket({
    host: process.env.NEXT_PUBLIC_PARTYKIT_HOST ?? "localhost:8788",
    party: "postit-app",
    // InSync starts its own directory so it seeds from the InSync demo data,
    // not the old Postit snapshot.
    room: "insync-directory",
    onOpen() {
      setTimeout(() => {
        if (!receivedDirectorySync.current) {
          directorySocket.send(JSON.stringify({ type: "sync", groups: groupsRef.current.map((g) => ({ ...g, media: [] })) }));
        }
      }, 600);
    },
    onMessage(event) {
      const msg: { type?: string; groups?: unknown } = JSON.parse(event.data);
      if (msg.type === "sync" && isValidGroupsSnapshot(msg.groups)) {
        receivedDirectorySync.current = true;
        const incoming = msg.groups;
        const byId = new Map(groupsRef.current.map((g) => [g.id, g]));
        const merged = incoming.map((stub) => ({ ...stub, media: byId.get(stub.id)?.media ?? [] }));
        groupsRef.current = merged;
        setGroups(merged);
      } else if (msg.type === "delete-group" && typeof (msg as { groupId?: unknown }).groupId === "string") {
        const groupId = (msg as { groupId: string }).groupId;
        const next = groupsRef.current.filter((g) => g.id !== groupId);
        groupsRef.current = next;
        setGroups(next);
      }
    },
  });

  // Only connected while a group is open, and only ever carries that one
  // group's `media` array — so no single request has to touch more photos
  // than the group currently on screen.
  const groupSocket = usePartySocket({
    host: process.env.NEXT_PUBLIC_PARTYKIT_HOST ?? "localhost:8788",
    party: "postit-app",
    room: activeGroupId ? `insync-group-${activeGroupId}` : "no-active-group",
    enabled: activeGroupId !== null,
    onOpen() {
      const id = activeGroupId;
      setTimeout(() => {
        if (!id || receivedGroupSync.current) return;
        const local = groupsRef.current.find((g) => g.id === id);
        if (local) groupSocket.send(JSON.stringify({ type: "sync", groups: [local] }));
      }, 600);
    },
    onMessage(event) {
      const msg: { type?: string; groups?: unknown } = JSON.parse(event.data);
      if (msg.type === "sync" && isValidGroupsSnapshot(msg.groups) && msg.groups[0] && activeGroupId) {
        receivedGroupSync.current = true;
        const incoming = msg.groups[0];
        const merged = groupsRef.current.map((g) => (g.id === incoming.id ? { ...g, media: incoming.media } : g));
        groupsRef.current = merged;
        setGroups(merged);
      }
    },
  });

  const syncGroups = (next: Group[], prev: Group[]) => {
    directorySocket.send(JSON.stringify({ type: "sync", groups: next.map((g) => ({ ...g, media: [] })) }));
    if (activeGroupId) {
      const active = next.find((g) => g.id === activeGroupId);
      const prevActive = prev.find((g) => g.id === activeGroupId);
      if (active && active.media !== prevActive?.media) {
        groupSocket.send(JSON.stringify({ type: "sync", groups: [active] }));
      }
    }
  };

  const commitGroups = (next: Group[]) => {
    const prev = groupsRef.current;
    // Stamp only the groups that actually changed (or are new) — every
    // commitGroups call site keeps the same object reference for groups it
    // didn't touch, so this doubles as a cheap "did this group change" check.
    // The party server uses this to merge concurrent edits instead of one
    // client's full resync blotting out another's.
    const prevById = new Map(prev.map((g) => [g.id, g]));
    const stamped = next.map((g) => (prevById.get(g.id) === g ? g : { ...g, updatedAt: Date.now() }));
    groupsRef.current = stamped;
    setGroups(stamped);
    syncGroups(stamped, prev);
  };
  const [screen, setScreen] = useState<Screen>("posts");
  const [activePostId, setActivePostId] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [joiningWithCode, setJoiningWithCode] = useState(false);
  const [createdGroup, setCreatedGroup] = useState<{ name: string; code: string } | null>(null);
  const [creatingPost, setCreatingPost] = useState(false);
  const [invitingTeam, setInvitingTeam] = useState(false);
  const [linkingInstagram, setLinkingInstagram] = useState(false);
  const [connectingInstagram, setConnectingInstagram] = useState(false);
  const [liveCursors, setLiveCursors] = useState(true);
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [toasts, setToasts] = useState<Toast[]>([]);
  // Drafts on the dashboard are ordered by when *you* last opened them, not the whole team.
  const [recent, setRecent] = useState<Record<string, number>>({});
  const openedPost = (id: string) => {
    setRecent((prev) => {
      const next = { ...prev, [id]: Date.now() };
      try {
        if (user) window.localStorage.setItem(`insync-recent-${user.id}`, JSON.stringify(next));
      } catch {
        // storage can be blocked; the order still works for this visit
      }
      return next;
    });
  };

  useEffect(() => {
    const stored = window.localStorage.getItem("postit-live-cursors");
    if (stored !== null) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLiveCursors(stored !== "0");
    }
  }, []);

  const toggleLiveCursors = () => {
    setLiveCursors((v) => {
      const next = !v;
      window.localStorage.setItem("postit-live-cursors", next ? "1" : "0");
      return next;
    });
  };

  useEffect(() => {
    const stored = window.localStorage.getItem("insync-theme");
    if (stored === "light" || stored === "dark") {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTheme(stored);
    }
  }, []);

  const toggleTheme = () => {
    setTheme((t) => {
      const next = t === "dark" ? "light" : "dark";
      window.localStorage.setItem("insync-theme", next);
      return next;
    });
  };

  const pushToast = (text: string) => {
    const id = ++toastId;
    setToasts((t) => [...t.slice(-2), { id, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4000);
  };

  const updateGroup = (id: string, fn: (g: Group) => Group) => {
    commitGroups(groupsRef.current.map((g) => (g.id === id ? fn(g) : g)));
  };

  const pushActivity = (groupId: string, entry: Omit<ActivityItem, "id" | "at">) => {
    updateGroup(groupId, (g) => ({
      ...g,
      activity: [{ ...entry, id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, at: Date.now() }, ...g.activity],
    }));
  };

  const handleSignUp = (name: string, email: string, username: string) => {
    const id = `u-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    setUser({ id, name, email, username: normalizeHandle(username) || `@${slugify(name)}`, color: hashColor(email || username || name) });
    setStage("connectInstagram");
  };

  const handleFinishOnboarding = (instagram?: string) => {
    setUser((u) => (u ? { ...u, instagram } : u));
    setStage("groups");
    pushToast(instagram ? `Linked <em>${instagram}</em>. Pick a group to get started.` : "Pick a group to get started.");
  };

  const ensureMembership = (groupId: string) => {
    if (!user) return;
    const group = groupsRef.current.find((g) => g.id === groupId);
    if (!group || group.inviteOnly || group.members.some((m) => m.id === user.id)) return;
    const me: Member = { id: user.id, name: user.name, email: user.email, username: user.username, role: "member", color: user.color, fg: "#fff" };
    commitGroups(groupsRef.current.map((g) => (g.id === groupId ? { ...g, members: [...g.members, me] } : g)));
  };

  const handleSelectGroup = (id: string) => {
    ensureMembership(id);
    setActiveGroupId(id);
    setScreen("posts");
    setActivePostId(null);
    setStage("app");
    setMenuOpen(false);
  };

  const handleCreateGroup = (name: string, invitees: Member[], instagramAccounts: InstagramAccount[]) => {
    if (!user) return;
    const id = `${slugify(name)}-${Date.now().toString(36)}`;
    const color = GROUP_COLORS[groups.length % GROUP_COLORS.length];
    const me: Member = { id: user.id, name: user.name, email: user.email, username: user.username, role: "admin", color: user.color, fg: "#fff" };
    const members = [me];
    const invites: GroupInvite[] = invitees
      .filter((m) => (m.email || m.username) && !isInMembers(m.email || m.username, members))
      .map((m) => ({
        id: `inv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        identifier: m.email || m.username,
        role: m.role,
        invitedById: user.id,
        invitedByName: user.name,
        at: Date.now(),
      }));
    const makeActivityId = () => `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const activity: ActivityItem[] = [];
    for (const m of invitees) {
      activity.push({
        id: makeActivityId(),
        at: Date.now(),
        actorName: user.name,
        color: user.color,
        fg: "#fff",
        verb: `invited ${m.name} as ${m.role === "admin" ? "an admin" : "a team member"} to`,
        target: name,
        icon: "plus",
      });
    }
    if (instagramAccounts.length) {
      activity.push({
        id: makeActivityId(),
        at: Date.now(),
        actorName: user.name,
        color: user.color,
        fg: "#fff",
        verb: `linked ${instagramAccounts.map((a) => a.handle).join(", ")} to`,
        target: name,
        icon: "instagram",
      });
    }
    const code = generateRoomCode(groupsRef.current);
    const group: Group = { id, name, color, members, instagramAccounts, media: [], folders: [], posts: [], chat: [], inviteOnly: true, invites, code, activity: activity.reverse() };
    commitGroups([...groupsRef.current, group]);
    setActiveGroupId(id);
    setScreen("posts");
    setActivePostId(null);
    setStage("app");
    setCreatingGroup(false);
    setCreatedGroup({ name, code });
    if (invites.length) pushToast(`Sent ${invites.length} invite${invites.length === 1 ? "" : "s"}.`);
    if (!instagramAccounts.length) pushToast("Link an Instagram account before you post.");
  };

  const handleJoinWithCode = (raw: string): string | undefined => {
    if (!user) return "Sign in first.";
    const code = normalizeRoomCode(raw);
    if (!code) return "Enter a code.";
    const group = groupsRef.current.find((g) => g.code && normalizeRoomCode(g.code) === code);
    if (!group) return "That code doesn't match a group.";
    if (!group.members.some((m) => m.id === user.id)) {
      const me: Member = { id: user.id, name: user.name, email: user.email, username: user.username, role: "member", color: user.color, fg: "#fff" };
      commitGroups(groupsRef.current.map((g) => (g.id === group.id ? { ...g, members: [...g.members, me] } : g)));
    }
    setJoiningWithCode(false);
    handleSelectGroup(group.id);
    pushToast(`Joined <em>${group.name}</em>.`);
    return undefined;
  };

  const handleDeleteGroup = (groupId: string) => {
    const group = groupsRef.current.find((g) => g.id === groupId);
    if (!group) return;
    commitGroups(groupsRef.current.filter((g) => g.id !== groupId));
    // A plain resync can't tell "deleted" apart from "this client doesn't know
    // about it yet" (both just omit the group), so the server would otherwise
    // let someone else's next sync bring it back. This says so explicitly.
    directorySocket.send(JSON.stringify({ type: "delete-group", groupId, deletedAt: Date.now() }));
    if (activeGroupId === groupId) {
      setActiveGroupId(null);
      setStage("groups");
      setScreen("posts");
      setActivePostId(null);
    }
    pushToast(`Deleted <em>${group.name}</em>.`);
  };

  const handleUpdateProfile = (fn: (u: CurrentUser) => CurrentUser) => {
    setUser((u) => (u ? fn(u) : u));
  };

  const handleSaveMembers = (groupId: string, nextMembers: Member[], nextInvites: GroupInvite[]) => {
    const group = groups.find((g) => g.id === groupId);
    if (!group) return;
    const prevInviteIds = new Set((group.invites ?? []).map((i) => i.id));
    const sent = nextInvites.filter((i) => !prevInviteIds.has(i.id));
    let members = nextMembers;
    if (members.length && !members.some((m) => m.role === "admin")) {
      members = members.map((m, i) => (i === 0 ? { ...m, role: "admin" } : m));
    }
    const prevIds = new Set(group.members.map((m) => m.id));
    const nextIds = new Set(members.map((m) => m.id));
    const added = members.filter((m) => !prevIds.has(m.id));
    const removed = group.members.filter((m) => !nextIds.has(m.id));
    updateGroup(groupId, (g) => ({ ...g, members, invites: nextInvites }));
    for (const inv of sent) {
      pushActivity(groupId, { actorName: user?.name ?? "You", color: user?.color ?? "#888", fg: "#fff", verb: `invited ${inv.identifier} as ${inv.role === "admin" ? "an admin" : "a team member"} to`, target: group.name, icon: "plus" });
    }
    for (const m of added) {
      pushActivity(groupId, { actorName: user?.name ?? "You", color: user?.color ?? "#888", fg: "#fff", verb: `invited ${m.name} as ${m.role === "admin" ? "an admin" : "a team member"} to`, target: group.name, icon: "plus" });
    }
    for (const m of removed) {
      pushActivity(groupId, { actorName: user?.name ?? "You", color: user?.color ?? "#888", fg: "#fff", verb: `removed ${m.name} from`, target: group.name, icon: "x" });
    }
    for (const m of members) {
      const prev = group.members.find((p) => p.id === m.id);
      if (prev && prevIds.has(m.id) && prev.role !== m.role) {
        pushActivity(groupId, {
          actorName: user?.name ?? "You",
          color: user?.color ?? "#888",
          fg: "#fff",
          verb: `made ${m.name} ${m.role === "admin" ? "an admin" : "a team member"} in`,
          target: group.name,
          icon: "sliders",
        });
      }
    }
    setInvitingTeam(false);
    pushToast(sent.length ? `Sent ${sent.length === 1 ? "an invite" : `${sent.length} invites`} to ${sent.map((i) => i.identifier).join(", ")}.` : "Updated the team.");
  };

  const handleRespondInvite = (groupId: string, inviteId: string, accept: boolean) => {
    if (!user) return;
    const group = groupsRef.current.find((g) => g.id === groupId);
    const invite = group?.invites?.find((i) => i.id === inviteId);
    if (!group || !invite) return;
    const me: Member = { id: user.id, name: user.name, email: user.email, username: user.username, role: invite.role, color: user.color, fg: "#fff" };
    updateGroup(groupId, (g) => ({
      ...g,
      invites: (g.invites ?? []).filter((i) => i.id !== inviteId),
      members: accept && !g.members.some((m) => m.id === user.id) ? [...g.members, me] : g.members,
    }));
    pushActivity(groupId, { actorName: user.name, color: user.color, fg: "#fff", verb: accept ? "joined" : "declined the invite to", target: group.name, icon: accept ? "check" : "x" });
    if (accept) {
      handleSelectGroup(groupId);
      pushToast(`You joined <em>${group.name}</em>.`);
    } else {
      pushToast(`Declined the invite to <em>${group.name}</em>.`);
    }
  };

  const handleSaveInstagram = (groupId: string, accounts: InstagramAccount[]) => {
    const group = groups.find((g) => g.id === groupId);
    const grew = group ? accounts.length > group.instagramAccounts.length : false;
    updateGroup(groupId, (g) => ({ ...g, instagramAccounts: accounts }));
    setLinkingInstagram(false);
    if (group && grew) {
      pushActivity(groupId, { actorName: user?.name ?? "You", color: user?.color ?? "#888", fg: "#fff", verb: "linked Instagram accounts for", target: group.name, icon: "instagram" });
    }
    pushToast(accounts.length ? "Instagram accounts updated." : "Removed all linked accounts.");
  };

  const handleCreatePost = (name: string, when: string) => {
    if (!activeGroupId) return;
    const id = `${slugify(name)}-${Date.now().toString(36)}`;
    const folderId = `folder-${id}`;
    const date = when.trim() || `Added ${formatToday()}`;
    const post: PostCard = {
      id,
      name,
      date,
      folderId,
      drafts: 0,
      ready: 0,
      pending: 0,
      draft: { slideIds: [], caption: "", votes: {} },
      posted: false,
      postedAt: null,
      scheduledFor: null,
    };
    const folder: MediaFolder = { id: folderId, name };
    updateGroup(activeGroupId, (g) => ({ ...g, posts: [...g.posts, post], folders: [...g.folders, folder] }));
    pushActivity(activeGroupId, { actorName: user?.name ?? "You", color: user?.color ?? "#888", fg: "#fff", verb: "created the post", target: name, icon: "folder" });
    openedPost(id);
    setActivePostId(id);
    setScreen("post");
    setCreatingPost(false);
    pushToast(`Created <em>${name}</em>. Add some photos to get started.`);
  };

  const handleDeletePost = (groupId: string, postId: string) => {
    const group = groupsRef.current.find((g) => g.id === groupId);
    const post = group?.posts.find((p) => p.id === postId);
    if (!group || !post) return;
    updateGroup(groupId, (g) => ({
      ...g,
      posts: g.posts.filter((p) => p.id !== postId),
      folders: g.folders.filter((f) => f.id !== post.folderId),
      media: g.media.map((m) => (m.folderId === post.folderId ? { ...m, folderId: null } : m)),
    }));
    if (activeGroupId === groupId && activePostId === postId) {
      setActivePostId(null);
      setScreen("posts");
    }
    pushToast(`Deleted <em>${post.name}</em>.`);
  };

  const handleAddMedia = (files: FileList, folderId: string | null = null) => {
    if (!activeGroupId || !user) return;
    const picked = Array.from(files).filter((f) => f.type.startsWith("image/"));
    if (!picked.length) return;
    const groupId = activeGroupId;
    const uploaderName = user.name;
    const uploaderColor = user.color;
    Promise.all(picked.map((f) => compressImageFile(f).catch(() => null))).then((urls) => {
      const newPhotos: Photo[] = picked.map((f, i) => ({
        id: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
        name: f.name,
        url: urls[i],
        tone: (i * 29 + 13) % 85 + 8,
        uploadedBy: uploaderName,
        at: Date.now(),
        folderId,
      }));
      updateGroup(groupId, (g) => ({ ...g, media: [...g.media, ...newPhotos] }));
      const groupName = groupsRef.current.find((g) => g.id === groupId)?.name;
      pushActivity(groupId, {
        actorName: uploaderName,
        color: uploaderColor,
        fg: "#fff",
        verb: `added ${newPhotos.length} ${newPhotos.length === 1 ? "photo" : "photos"} to`,
        target: groupName,
        icon: "image",
      });
      pushToast(`Added ${newPhotos.length} ${newPhotos.length === 1 ? "photo" : "photos"}.`);
    });
  };

  const handleCreateFolder = (name: string, alsoCreatePost = false) => {
    if (!activeGroupId || !name.trim()) return;
    const trimmed = name.trim();
    const folderId = `folder-${slugify(trimmed)}-${Date.now().toString(36)}`;
    const folder: MediaFolder = { id: folderId, name: trimmed };
    if (!alsoCreatePost) {
      updateGroup(activeGroupId, (g) => ({ ...g, folders: [...g.folders, folder] }));
      return;
    }
    const postId = `${slugify(trimmed)}-${Date.now().toString(36)}`;
    const post: PostCard = {
      id: postId,
      name: trimmed,
      date: `Added ${formatToday()}`,
      folderId,
      drafts: 0,
      ready: 0,
      pending: 0,
      draft: { slideIds: [], caption: "", votes: {} },
      posted: false,
      postedAt: null,
      scheduledFor: null,
    };
    updateGroup(activeGroupId, (g) => ({ ...g, folders: [...g.folders, folder], posts: [...g.posts, post] }));
    pushActivity(activeGroupId, { actorName: user?.name ?? "You", color: user?.color ?? "#888", fg: "#fff", verb: "created the post", target: trimmed, icon: "folder" });
    openedPost(postId);
    setActivePostId(postId);
    setScreen("post");
    pushToast(`Created <em>${trimmed}</em>. Add some photos to get started.`);
  };

  const handleDeleteFolder = (folderId: string) => {
    if (!activeGroupId) return;
    updateGroup(activeGroupId, (g) => ({
      ...g,
      folders: g.folders.filter((f) => f.id !== folderId),
      media: g.media.map((m) => (m.folderId === folderId ? { ...m, folderId: null } : m)),
    }));
  };

  const handleMoveToFolder = (photoId: string, folderId: string | null) => {
    if (!activeGroupId) return;
    updateGroup(activeGroupId, (g) => ({ ...g, media: g.media.map((m) => (m.id === photoId ? { ...m, folderId } : m)) }));
  };

  // Deletes the photo itself (not just one post's use of it), so it also has
  // to drop out of every draft that referenced it: the carousel, its votes,
  // its per-photo edit, and any tag spot pinned to it.
  const handleDeleteMedia = (photoId: string) => {
    if (!activeGroupId) return;
    updateGroup(activeGroupId, (g) => ({
      ...g,
      media: g.media.filter((m) => m.id !== photoId),
      posts: g.posts.map((p) => {
        const draft = p.draft;
        if (!draft.slideIds.includes(photoId)) return p;
        const votes = { ...draft.votes };
        delete votes[photoId];
        const edits = draft.edits ? { ...draft.edits } : undefined;
        if (edits) delete edits[photoId];
        const tagSpots = draft.tagSpots
          ? Object.fromEntries(Object.entries(draft.tagSpots).filter(([, spot]) => spot.photoId !== photoId))
          : undefined;
        return { ...p, draft: { ...draft, slideIds: draft.slideIds.filter((id) => id !== photoId), votes, edits, tagSpots } };
      }),
    }));
    pushToast("Photo deleted.");
  };

  const handleUpdateDraft = (postId: string, fn: (draft: Draft) => Draft) => {
    if (!activeGroupId) return;
    updateGroup(activeGroupId, (g) => ({
      ...g,
      posts: g.posts.map((p) => (p.id === postId ? { ...p, draft: fn(p.draft) } : p)),
    }));
  };

  const handleSetPosted = (postId: string, posted: boolean) => {
    if (!activeGroupId) return;
    const postName = groups.find((g) => g.id === activeGroupId)?.posts.find((p) => p.id === postId)?.name ?? "a post";
    updateGroup(activeGroupId, (g) => ({
      ...g,
      posts: g.posts.map((p) => (p.id === postId ? { ...p, posted, postedAt: posted ? Date.now() : null, scheduledFor: null } : p)),
    }));
    pushActivity(activeGroupId, {
      actorName: user?.name ?? "You",
      color: user?.color ?? "#888",
      fg: "#fff",
      verb: posted ? `marked ${postName} as posted` : `moved ${postName} back to drafts`,
      icon: posted ? "check" : "folder",
    });
  };

  const handleSchedule = (postId: string, scheduledFor: number) => {
    if (!activeGroupId) return;
    const postName = groups.find((g) => g.id === activeGroupId)?.posts.find((p) => p.id === postId)?.name ?? "a post";
    updateGroup(activeGroupId, (g) => ({
      ...g,
      posts: g.posts.map((p) => (p.id === postId ? { ...p, scheduledFor, posted: false, postedAt: null } : p)),
    }));
    const when = new Date(scheduledFor).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    pushActivity(activeGroupId, {
      actorName: user?.name ?? "You",
      color: user?.color ?? "#888",
      fg: "#fff",
      verb: `scheduled ${postName} for ${when}`,
      icon: "clock",
    });
    pushToast(`Scheduled <em>${postName}</em> for ${when}.`);
  };

  const handleDropPhotoOnPost = (postId: string, photoId: string) => {
    handleUpdateDraft(postId, (draft) => (draft.slideIds.includes(photoId) ? draft : { ...draft, slideIds: [...draft.slideIds, photoId] }));
  };

  const handleTogglePinMessage = (groupId: string, msgId: string) => {
    updateGroup(groupId, (g) => ({ ...g, chat: g.chat.map((m) => (m.id === msgId ? { ...m, pinned: !m.pinned } : m)) }));
  };

  const handleSendChat = (groupId: string, text: string) => {
    if (!user || !text.trim()) return;
    const msg: ChatMessage = { id: `msg-${Date.now()}`, at: Date.now(), authorId: user.id, authorName: user.name, color: user.color, fg: "#fff", text: text.trim() };
    updateGroup(groupId, (g) => ({ ...g, chat: [...g.chat, msg] }));
  };

  const handlePoll = (groupId: string, op: PollOp) => {
    if (!user) return;
    const me = user;
    const vote = (opts: PollOption[], voterId: string, optionId: string) => {
      const had = opts.find((o) => o.id === optionId)?.votes.includes(voterId);
      // one choice each: tapping your choice again clears it, tapping another moves it
      return opts.map((o) => ({ ...o, votes: o.id === optionId && !had ? [...o.votes.filter((v) => v !== voterId), voterId] : o.votes.filter((v) => v !== voterId) }));
    };
    const editPoll = (msgId: string, fn: (opts: PollOption[]) => PollOption[]) =>
      updateGroup(groupId, (g) => ({ ...g, chat: g.chat.map((m) => (m.id === msgId && m.poll ? { ...m, poll: { options: fn(m.poll.options) } } : m)) }));

    if (op.kind === "create") {
      const options = op.options.map((t) => t.trim()).filter(Boolean);
      if (options.length < 2) return;
      const id = `msg-${Date.now()}`;
      const msg: ChatMessage = {
        id,
        at: Date.now(),
        authorId: me.id,
        authorName: me.name,
        color: me.color,
        fg: "#fff",
        text: op.question.trim(),
        poll: { options: options.map((t, i) => ({ id: `${id}-o${i}`, text: t, votes: [] })) },
      };
      updateGroup(groupId, (g) => ({ ...g, chat: [...g.chat, msg] }));
      // a teammate weighs in, like they would in a real group chat
      const others = (groups.find((g) => g.id === groupId)?.members ?? []).filter((m) => m.id !== me.id);
      if (others.length) {
        const voter = others[Math.floor(Math.random() * others.length)];
        const pick = msg.poll!.options[Math.floor(Math.random() * options.length)];
        setTimeout(() => editPoll(id, (opts) => vote(opts, voter.id, pick.id)), 1400 + Math.random() * 1200);
      }
      return;
    }
    if (op.kind === "vote") return editPoll(op.msgId, (opts) => vote(opts, me.id, op.optionId));
    const text = op.text.trim();
    if (!text) return;
    editPoll(op.msgId, (opts) => (opts.some((o) => o.text.toLowerCase() === text.toLowerCase()) ? opts : [...opts, { id: `${op.msgId}-o${Date.now()}`, text, votes: [] }]));
  };

  const handleSwitchGroup = () => {
    setStage("groups");
    setScreen("posts");
    setActivePostId(null);
    setMenuOpen(false);
    setInvitingTeam(false);
    setLinkingInstagram(false);
  };

  const handleSignOut = () => {
    setStage("signup");
    setUser(null);
    setActiveGroupId(null);
    setScreen("posts");
    setActivePostId(null);
    setMenuOpen(false);
    setCreatingGroup(false);
    setCreatingPost(false);
    setInvitingTeam(false);
    setLinkingInstagram(false);
  };

  const activeGroup = groups.find((g) => g.id === activeGroupId) ?? null;

  return (
    <div className={styles.page} data-theme={theme}>
      {stage === "signup" && <SignupScreen onSignUp={handleSignUp} />}

      {stage === "connectInstagram" && <ConnectInstagramScreen onFinish={handleFinishOnboarding} />}

      {stage === "groups" && user && (
        <GroupPicker
          user={user}
          groups={groups.filter((g) => canSeeGroup(g, user))}
          invitations={groups.flatMap((g) =>
            g.members.some((m) => m.id === user.id) ? [] : (g.invites ?? []).filter((i) => inviteMatchesUser(i, user)).map((invite) => ({ group: g, invite }))
          )}
          onRespondInvite={handleRespondInvite}
          onSelect={handleSelectGroup}
          onCreate={() => setCreatingGroup(true)}
          onJoinWithCode={() => setJoiningWithCode(true)}
          onSignOut={handleSignOut}
          onDeleteGroup={handleDeleteGroup}
          onUpdateProfile={handleUpdateProfile}
          theme={theme}
          onToggleTheme={toggleTheme}
          onConnectInstagram={() => setConnectingInstagram(true)}
        />
      )}

      {stage === "app" && user && activeGroup && (
        <AppShell
          user={user}
          group={activeGroup}
          screen={screen}
          activePostId={activePostId}
          menuOpen={menuOpen}
          liveCursors={liveCursors}
          onToggleLiveCursors={toggleLiveCursors}
          theme={theme}
          onToggleTheme={toggleTheme}
          onToggleMenu={() => setMenuOpen((v) => !v)}
          onSwitchGroup={handleSwitchGroup}
          groups={groups.filter((g) => canSeeGroup(g, user))}
          onSelectGroup={handleSelectGroup}
          onSignOut={handleSignOut}
          onInvite={() => setInvitingTeam(true)}
          onOpenInstagram={() => setLinkingInstagram(true)}
          onOpenPosts={() => {
            setScreen("posts");
            setActivePostId(null);
          }}
          onOpenPosted={() => {
            setScreen("posted");
            setActivePostId(null);
          }}
          onOpenActivity={() => {
            setScreen("activity");
            setActivePostId(null);
          }}
          onOpenMedia={() => {
            setScreen("media");
            setActivePostId(null);
          }}
          onOpenPost={(id) => {
            openedPost(id);
            setActivePostId(id);
            setScreen("post");
          }}
          recent={recent}
          onReorderFeed={(ids) => updateGroup(activeGroup.id, (g) => ({ ...g, feedOrder: ids }))}
          onNewPost={() => setCreatingPost(true)}
          onAddMedia={handleAddMedia}
          onCreateFolder={handleCreateFolder}
          onDeleteFolder={handleDeleteFolder}
          onMoveToFolder={handleMoveToFolder}
          onDeleteMedia={handleDeleteMedia}
          onUpdateDraft={handleUpdateDraft}
          onSetPosted={handleSetPosted}
          onSchedule={handleSchedule}
          onDropPhotoOnPost={handleDropPhotoOnPost}
          onDeletePost={(postId) => handleDeletePost(activeGroup.id, postId)}
          onSendChat={(text) => handleSendChat(activeGroup.id, text)}
          onPoll={(op) => handlePoll(activeGroup.id, op)}
          onTogglePin={(msgId) => handleTogglePinMessage(activeGroup.id, msgId)}
        />
      )}

      {creatingGroup && <CreateGroupModal allGroups={groups} onCreate={handleCreateGroup} onCancel={() => setCreatingGroup(false)} />}
      {joiningWithCode && <JoinWithCodeModal onJoin={handleJoinWithCode} onCancel={() => setJoiningWithCode(false)} />}
      {createdGroup && <CreatedGroupModal name={createdGroup.name} code={createdGroup.code} onDone={() => setCreatedGroup(null)} />}
      {creatingPost && <CreatePostModal onCreate={handleCreatePost} onCancel={() => setCreatingPost(false)} />}
      {invitingTeam && activeGroup && user && (
        <InviteModal
          group={activeGroup}
          allGroups={groups}
          me={user}
          isAdmin={isMasterAdmin(user) || activeGroup.members.find((m) => m.id === user.id)?.role === "admin"}
          onSave={(members, invites) => handleSaveMembers(activeGroup.id, members, invites)}
          onCancel={() => setInvitingTeam(false)}
        />
      )}
      {linkingInstagram && activeGroup && (
        <InstagramModal group={activeGroup} onSave={(accounts) => handleSaveInstagram(activeGroup.id, accounts)} onCancel={() => setLinkingInstagram(false)} />
      )}
      {connectingInstagram && user && (
        <div className={styles.overlay} onClick={() => setConnectingInstagram(false)}>
          <div onClick={(e) => e.stopPropagation()} style={{ display: "contents" }}>
            <ConnectInstagram
              intro="Connect your personal account so teammates can tag and credit you. You can skip this and do it later from your profile."
              onConnect={(h) => {
                handleUpdateProfile((u) => ({ ...u, instagram: h }));
                setConnectingInstagram(false);
              }}
              onCancel={() => setConnectingInstagram(false)}
            />
          </div>
        </div>
      )}

      <div className={styles.toastWrap}>
        {toasts.map((t) => (
          <div key={t.id} className={styles.toast}>
            <span dangerouslySetInnerHTML={{ __html: t.text }} />
          </div>
        ))}
      </div>
    </div>
  );
}

function SignupScreen({ onSignUp }: { onSignUp: (name: string, email: string, username: string) => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");

  const canSubmit = name.trim().length > 0;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    onSignUp(name.trim(), email.trim(), username.trim());
  };

  return (
    <div className={`${styles.loginWrap} ${styles.loginWrapGroups}`}>
      <div className={styles.loginIntro}>
        <div className={styles.wm}>
          <Logo variant="wordmark" height={64} />
        </div>
        <div className={styles.loginIntroBottom}>
          <p>One shared board for the whole shoot. Upload, credit, vote and build the post together.</p>
          <p className={styles.proto}>Prototype for user testing — nothing you type is sent anywhere.</p>
        </div>
      </div>
      <form className={`${styles.loginCard} ${styles.loginCardCenter}`} onSubmit={submit}>
        <div className={styles.loginLogo}>
          <Logo variant="mark" height={48} />
        </div>
        <h2>Jump in</h2>
        <p className={styles.sub}>Just your name gets you in. Email and a username are optional — add them if you want.</p>
        <div className={styles.field}>
          <label htmlFor="name">Name</label>
          <input id="name" className={styles.input} value={name} onChange={(e) => setName(e.target.value)} placeholder="Jamie Rivera" autoComplete="name" autoFocus />
        </div>
        <div className={styles.field}>
          <label htmlFor="email">
            Email <span className={styles.fieldNote}>(optional)</span>
          </label>
          <input
            id="email"
            type="email"
            className={styles.input}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="jamie@example.com"
            autoComplete="email"
          />
        </div>
        <div className={styles.field}>
          <label htmlFor="username">
            Username <span className={styles.fieldNote}>(optional)</span>
          </label>
          <input id="username" className={styles.input} value={username} onChange={(e) => setUsername(e.target.value)} placeholder="@jamie.rivera" autoComplete="username" />
        </div>
        <button type="submit" className={styles.btnPrimary} disabled={!canSubmit}>
          Continue
        </button>
      </form>
    </div>
  );
}

function ConnectInstagramScreen({ onFinish }: { onFinish: (instagram?: string) => void }) {
  return (
    <div className={styles.loginWrap}>
      <div className={styles.loginIntro}>
        <div className={styles.wm}>
          <Logo variant="wordmark" height={64} />
        </div>
        <div className={styles.loginIntroBottom}>
          <p>
            Link <em>your own</em> Instagram if you&rsquo;d like your profile to show it.
          </p>
          <p className={styles.proto}>InSync is often used at work, so this step is never required. Each group links the brand account it posts to.</p>
        </div>
      </div>
      <ConnectInstagram
        intro="Connect your personal account so teammates can tag and credit you. You can skip this and do it later from your profile."
        onConnect={(h) => onFinish(h)}
        onCancel={() => onFinish(undefined)}
      />
    </div>
  );
}

function GroupPicker({
  user,
  groups,
  invitations,
  onRespondInvite,
  onSelect,
  onCreate,
  onJoinWithCode,
  onSignOut,
  onDeleteGroup,
  onUpdateProfile,
  theme,
  onToggleTheme,
  onConnectInstagram,
}: {
  user: CurrentUser;
  groups: Group[];
  invitations: { group: Group; invite: GroupInvite }[];
  onRespondInvite: (groupId: string, inviteId: string, accept: boolean) => void;
  onSelect: (id: string) => void;
  onCreate: () => void;
  onJoinWithCode: () => void;
  onSignOut: () => void;
  onDeleteGroup: (id: string) => void;
  onUpdateProfile: (fn: (u: CurrentUser) => CurrentUser) => void;
  theme: "dark" | "light";
  onToggleTheme: () => void;
  onConnectInstagram: () => void;
}) {
  const first = user.name.trim().split(/\s+/)[0] || user.name;
  const [query, setQuery] = useState("");
  const [editingProfile, setEditingProfile] = useState(false);
  const filtered = groups.filter((g) => g.name.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <div className={`${styles.loginWrap} ${styles.loginWrapGroups}`}>
      <div className={styles.loginIntro}>
        <div className={styles.wm}>
          <Logo variant="wordmark" height={64} />
        </div>
        <div className={styles.loginIntroBottom}>
          <div className={styles.homeGreetRow}>
            <Avatar name={user.name} color={user.color} size="xl" />
            <b className={styles.homeGreetName}>Hi {first}!</b>
            <button
              type="button"
              className={styles.iconClose}
              title="Edit profile"
              aria-label="Edit profile"
              aria-pressed={editingProfile}
              onClick={() => setEditingProfile((v) => !v)}
            >
              <Icon name={editingProfile ? "x" : "edit"} size={14} />
            </button>
          </div>
          {editingProfile ? (
            <div className={styles.profileEditor}>
              <div className={styles.field}>
                <label htmlFor="pName">Name</label>
                <input id="pName" className={styles.input} value={user.name} onChange={(e) => onUpdateProfile((u) => ({ ...u, name: e.target.value }))} />
              </div>
              <div className={styles.field}>
                <label htmlFor="pUsername">
                  Username <span className={styles.fieldNote}>(optional)</span>
                </label>
                <input id="pUsername" className={styles.input} value={user.username} onChange={(e) => onUpdateProfile((u) => ({ ...u, username: e.target.value }))} />
              </div>
              <div className={styles.field}>
                <label htmlFor="pEmail">
                  Email <span className={styles.fieldNote}>(optional)</span>
                </label>
                <input id="pEmail" type="email" className={styles.input} value={user.email} onChange={(e) => onUpdateProfile((u) => ({ ...u, email: e.target.value }))} />
              </div>
              <div className={styles.field}>
                <label>Instagram</label>
                {user.instagram ? (
                  <div className={styles.igRow}>
                    <span className={`${styles.chip} ${styles.igChip}`}>
                      <Icon name="instagram" size={12} /> {user.instagram}
                      <button type="button" onClick={() => onUpdateProfile((u) => ({ ...u, instagram: undefined }))} title="Disconnect">
                        <Icon name="x" size={11} />
                      </button>
                    </span>
                    <button type="button" className={styles.btnGhost2} onClick={onConnectInstagram}>
                      Change
                    </button>
                  </div>
                ) : (
                  <button type="button" className={styles.btnSm} onClick={onConnectInstagram}>
                    <Icon name="instagram" size={14} /> Connect Instagram
                  </button>
                )}
              </div>
              <div className={styles.field}>
                <label>Color</label>
                <div className={styles.colorSwatchRow}>
                  {PROFILE_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      className={`${styles.colorSwatch} ${user.color === c ? styles.colorSwatchOn : ""}`}
                      style={{ "--c": c } as CSSProperties}
                      title="Set profile color"
                      aria-label={`Set profile color ${c}`}
                      aria-pressed={user.color === c}
                      onClick={() => onUpdateProfile((u) => ({ ...u, color: c }))}
                    />
                  ))}
                </div>
              </div>
              <div className={styles.field}>
                <label>Appearance</label>
                <button type="button" className={styles.btnGhost2} onClick={onToggleTheme}>
                  <Icon name={theme === "dark" ? "moon" : "sun"} size={14} /> {theme === "dark" ? "Dark" : "Light"} mode
                </button>
              </div>
            </div>
          ) : (
            <>
              <p>You can belong to more than one group. Each group manages its own team and posts to its own linked Instagram accounts.</p>
              <p className={styles.proto}>
                Signed in as {user.name}
                {user.email || user.username ? ` · ${user.email || user.username}` : ""} ·{" "}
                <button className={styles.signOutLink} onClick={onSignOut}>
                  Sign out
                </button>
              </p>
            </>
          )}
        </div>
      </div>
      <div className={styles.loginCard}>
        {invitations.length > 0 && (
          <div className={styles.inviteList}>
            <h3>
              <Icon name="mail" size={15} /> {invitations.length === 1 ? "You have an invite" : `You have ${invitations.length} invites`}
            </h3>
            {invitations.map(({ group: g, invite }) => (
              <div key={invite.id} className={styles.inviteCard}>
                <span className={styles.groupIcon} style={{ "--c": g.color, "--cf": inkOn(g.color) } as CSSProperties}>
                  {initials(g.name)}
                </span>
                <span className={styles.groupInfo}>
                  <b>{g.name}</b>
                  <span className={styles.groupStats}>
                    {invite.invitedByName} invited you as {invite.role === "admin" ? "an admin" : "a team member"} · {timeAgo(invite.at)}
                  </span>
                </span>
                <div className={styles.inviteActions}>
                  <button type="button" className={styles.btnGhost2} onClick={() => onRespondInvite(g.id, invite.id, false)}>
                    Decline
                  </button>
                  <button type="button" className={styles.btnSm} onClick={() => onRespondInvite(g.id, invite.id, true)}>
                    Join group
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        <h2>Which group do you want to work in?</h2>
        <p className={styles.sub}>
          {groups.length} {groups.length === 1 ? "group" : "groups"}
        </p>
        <label className={styles.searchRow}>
          <Icon name="search" size={18} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search groups" />
        </label>
        <div className={styles.groupList}>
          {filtered.map((g) => {
            const canDelete = isMasterAdmin(user) || g.members.find((m) => m.id === user.id)?.role === "admin";
            return (
              <div key={g.id} className={styles.cardWrap}>
                <button className={styles.groupCard} onClick={() => onSelect(g.id)}>
                  <span className={styles.groupIcon} style={{ "--c": g.color, "--cf": inkOn(g.color) } as CSSProperties}>
                    {initials(g.name)}
                  </span>
                  <span className={styles.groupInfo}>
                    <b>{g.name}</b>
                    <span className={styles.handle}>{primaryHandle(g)}</span>
                    <span className={styles.groupStats}>
                      {g.members.length} {g.members.length === 1 ? "person" : "people"} · {g.posts.length} {g.posts.length === 1 ? "post" : "posts"}
                    </span>
                  </span>
                  <span className={styles.groupDots}>
                    {g.members.map((m) => (
                      <Dot key={m.id} color={m.color} />
                    ))}
                  </span>
                </button>
                {canDelete && (
                  <button
                    className={styles.cardDelete}
                    title="Delete group"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (window.confirm(`Delete "${g.name}"? This can't be undone.`)) onDeleteGroup(g.id);
                    }}
                  >
                    <Icon name="x" size={12} />
                  </button>
                )}
              </div>
            );
          })}
          {filtered.length === 0 && <p className={styles.emptyTray}>No groups match &ldquo;{query}&rdquo;.</p>}
          <button className={`${styles.groupCard} ${styles.groupNew}`} onClick={onCreate}>
            <Icon name="plus" size={18} /> Create a group
          </button>
          <button className={`${styles.groupCard} ${styles.groupNew}`} onClick={onJoinWithCode}>
            <Icon name="key" size={18} /> Join with a code
          </button>
        </div>
      </div>
    </div>
  );
}

interface DraftMember {
  key: string;
  identifier: string;
  role: Role;
  existing?: Member;
}

function draftsToMembers(drafts: DraftMember[], contacts: Member[]): Member[] {
  return drafts
    .filter((d) => isValidIdentifier(d.identifier))
    .map((d) => {
      if (d.existing) return { ...d.existing, role: d.role };
      const known = findKnownContact(d.identifier, contacts);
      if (known) return { ...known, role: d.role };
      return makeMember(d.identifier, d.role);
    });
}

function TeamEditor({
  drafts,
  setDrafts,
  allGroups,
  canRemoveMembers = true,
  memberIds,
  addLabel = "Add teammate",
}: {
  drafts: DraftMember[];
  setDrafts: (fn: (d: DraftMember[]) => DraftMember[]) => void;
  allGroups: Group[];
  canRemoveMembers?: boolean;
  memberIds?: Set<string>;
  addLabel?: string;
}) {
  const addRow = () => setDrafts((d) => [...d, { key: `new-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`, identifier: "", role: "member" }]);
  const removeRow = (key: string) => setDrafts((d) => d.filter((r) => r.key !== key));
  const updateRow = (key: string, patch: Partial<DraftMember>) => setDrafts((d) => d.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const contacts = allGroups.flatMap((g) => g.members);
  const presentKeys = new Set(drafts.map((d) => d.identifier.trim().toLowerCase().replace(/^@/, "")).filter(Boolean));
  const freq = new Map<string, { member: Member; count: number }>();
  for (const m of contacts) {
    const key = (m.email || m.username).toLowerCase().replace(/^@/, "");
    if (!key || presentKeys.has(key)) continue;
    const prev = freq.get(key);
    if (prev) prev.count++;
    else freq.set(key, { member: m, count: 1 });
  }
  const suggestions = [...freq.values()].sort((a, b) => b.count - a.count).slice(0, 6);

  return (
    <div className={styles.memberEditor}>
      {drafts.map((d) => (
        <div key={d.key} className={`${styles.memberRow} ${memberIds ? styles.memberRowTagged : ""}`}>
          {memberIds && (d.existing && memberIds.has(d.existing.id) ? <Avatar name={d.existing.name} color={d.existing.color} fg={d.existing.fg} size="sm" /> : <span className={`${styles.pill} ${styles.pillWarn}`}>Invite</span>)}
          <input
            className={styles.input}
            placeholder="Email or @username"
            value={d.identifier}
            onChange={(e) => updateRow(d.key, { identifier: e.target.value, existing: undefined })}
          />
          <div className={styles.roleToggle}>
            <button type="button" className={`${styles.roleBtn} ${d.role === "member" ? styles.roleBtnOn : ""}`} onClick={() => updateRow(d.key, { role: "member" })}>
              Member
            </button>
            <button type="button" className={`${styles.roleBtn} ${d.role === "admin" ? styles.roleBtnOn : ""}`} onClick={() => updateRow(d.key, { role: "admin" })}>
              Admin
            </button>
          </div>
          {(canRemoveMembers || !d.existing) && (
            <button type="button" className={styles.iconClose} onClick={() => removeRow(d.key)} title="Remove">
              <Icon name="x" size={14} />
            </button>
          )}
        </div>
      ))}
      <button type="button" className={styles.btnGhost} onClick={addRow}>
        <Icon name="plus" size={14} /> {addLabel}
      </button>
      {suggestions.length > 0 && (
        <div className={styles.chipRow}>
          <span className={styles.chipLabel}>People you work with often</span>
          {suggestions.map(({ member }) => (
            <button
              type="button"
              key={member.id}
              className={styles.chip}
              onClick={() =>
                setDrafts((d) => [
                  ...d,
                  { key: `sugg-${member.id}-${Date.now()}`, identifier: member.email || member.username, role: "member", existing: member },
                ])
              }
            >
              + {member.name.split(/\s+/)[0]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function InstagramEditor({ handles, setHandles }: { handles: string[]; setHandles: (fn: (h: string[]) => string[]) => void }) {
  const [input, setInput] = useState("");
  const add = () => {
    const h = normalizeHandle(input);
    if (h && !handles.some((x) => x.toLowerCase() === h.toLowerCase())) setHandles((hs) => [...hs, h]);
    setInput("");
  };
  return (
    <div className={styles.igEditor}>
      <div className={styles.igRow}>
        <input
          className={styles.input}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="@youraccount"
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
        />
        <button type="button" className={styles.btnGhost2} onClick={add} disabled={!input.trim()}>
          <Icon name="plus" size={14} /> Add
        </button>
      </div>
      {handles.length > 0 && (
        <div className={styles.chipRow}>
          {handles.map((h) => (
            <span key={h} className={`${styles.chip} ${styles.igChip}`}>
              <Icon name="instagram" size={12} /> {h}
              <button type="button" onClick={() => setHandles((hs) => hs.filter((x) => x !== h))} title="Remove">
                <Icon name="x" size={11} />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function RoomCodeBlock({ code, compact }: { code: string; compact?: boolean }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard access can fail (permissions, insecure context); the code is still shown on screen.
    }
  };
  return (
    <div className={styles.field}>
      <label>Room code</label>
      <div className={`${styles.codeDisplay} ${compact ? styles.codeDisplayCompact : ""}`}>
        <span className={styles.codeDisplayText}>{formatRoomCode(code)}</span>
        <button type="button" className={styles.btnGhost2} onClick={copy}>
          <Icon name="copy" size={13} /> {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </div>
  );
}

function CreatedGroupModal({ name, code, onDone }: { name: string; code: string; onDone: () => void }) {
  return (
    <div className={styles.overlay} onClick={onDone}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        <h2>{name} created</h2>
        <p className={styles.sub}>Share this code so testers can join &mdash; no invite needed.</p>
        <RoomCodeBlock code={code} />
        <div className={styles.modalActions}>
          <button type="button" className={styles.btnPrimary} onClick={onDone}>
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}

function JoinWithCodeModal({ onJoin, onCancel }: { onJoin: (code: string) => string | undefined; onCancel: () => void }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!code.trim()) {
      setError("Enter a code.");
      return;
    }
    const result = onJoin(code);
    if (result) setError(result);
  };

  return (
    <div className={styles.overlay} onClick={onCancel}>
      <form className={styles.modal} onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h2>Join with a code</h2>
        <p className={styles.sub}>Ask whoever created the group for their room code.</p>
        <div className={styles.field}>
          <input
            className={`${styles.input} ${styles.codeInput}`}
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
              setError("");
            }}
            placeholder="X7K 2QP"
            autoFocus
            maxLength={8}
          />
          {error && <p className={styles.fieldError}>{error}</p>}
        </div>
        <div className={styles.modalActions}>
          <button type="button" className={styles.btnGhost} onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className={styles.btnPrimary} disabled={!code.trim()}>
            Join
          </button>
        </div>
      </form>
    </div>
  );
}

function CreateGroupModal({
  allGroups,
  onCreate,
  onCancel,
}: {
  allGroups: Group[];
  onCreate: (name: string, invitees: Member[], instagramAccounts: InstagramAccount[]) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState("");
  const [drafts, setDrafts] = useState<DraftMember[]>([]);
  const [igHandles, setIgHandles] = useState<string[]>([]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const contacts = allGroups.flatMap((g) => g.members);
    onCreate(
      name.trim(),
      draftsToMembers(drafts, contacts),
      igHandles.map((h) => ({ id: `${slugify(h)}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`, handle: h }))
    );
  };

  return (
    <div className={styles.overlay} onClick={onCancel}>
      <form className={`${styles.modal} ${styles.modalWide}`} onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h2>Create a group</h2>
        <p className={styles.sub}>Each group has its own team and posts to its own Instagram accounts.</p>
        <div className={styles.field}>
          <label htmlFor="gname">Group name</label>
          <input id="gname" className={styles.input} value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme Outdoors" autoFocus />
        </div>
        <div className={styles.field}>
          <label>Invite teammates (optional)</label>
          <p className={styles.fieldNote}>You&rsquo;ll be the admin. Everyone you add gets an invite and joins once they accept. Admins have final say on posting; team members can request a post.</p>
          <TeamEditor drafts={drafts} setDrafts={setDrafts} allGroups={allGroups} addLabel="Invite someone" />
        </div>
        <div className={styles.field}>
          <label>Link Instagram accounts</label>
          <p className={styles.fieldNote}>Optional for now — you&rsquo;ll need at least one linked account before this group can post.</p>
          <InstagramEditor handles={igHandles} setHandles={setIgHandles} />
        </div>
        <div className={styles.modalActions}>
          <button type="button" className={styles.btnGhost} onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className={styles.btnPrimary} disabled={!name.trim()}>
            Create group
          </button>
        </div>
      </form>
    </div>
  );
}

function InviteModal({
  group,
  allGroups,
  me,
  isAdmin,
  onSave,
  onCancel,
}: {
  group: Group;
  allGroups: Group[];
  me: CurrentUser;
  isAdmin: boolean;
  onSave: (members: Member[], invites: GroupInvite[]) => void;
  onCancel: () => void;
}) {
  const memberIds = new Set(group.members.map((m) => m.id));
  const [drafts, setDrafts] = useState<DraftMember[]>(() =>
    group.members.map((m) => ({ key: m.id, identifier: m.email || m.username, role: m.role, existing: m }))
  );
  const [pending, setPending] = useState<GroupInvite[]>(group.invites ?? []);

  const isMemberDraft = (d: DraftMember) => !!d.existing && memberIds.has(d.existing.id);
  const newInviteDrafts = drafts.filter((d) => !isMemberDraft(d) && isValidIdentifier(d.existing ? d.existing.email || d.existing.username : d.identifier));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return onCancel();
    const members = drafts.filter(isMemberDraft).map((d) => ({ ...d.existing!, role: d.role }));
    const invites = [...pending];
    for (const d of newInviteDrafts) {
      const identifier = (d.existing ? d.existing.email || d.existing.username : d.identifier).trim();
      if (isInMembers(identifier, members) || invites.some((i) => inviteKey(i.identifier) === inviteKey(identifier))) continue;
      invites.push({
        id: `inv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        identifier,
        role: d.role,
        invitedById: me.id,
        invitedByName: me.name,
        at: Date.now(),
      });
    }
    onSave(members, invites);
  };

  return (
    <div className={styles.overlay} onClick={onCancel}>
      <form className={`${styles.modal} ${styles.modalWide}`} onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h2>Team &amp; invites</h2>
        <p className={styles.sub}>
          Who&rsquo;s in <b>{group.name}</b>. Admins can post and invite people; team members can request a post.
        </p>

        {group.code && <RoomCodeBlock code={group.code} compact />}

        {isAdmin ? (
          <TeamEditor drafts={drafts} setDrafts={setDrafts} allGroups={allGroups} canRemoveMembers memberIds={memberIds} addLabel="Invite someone" />
        ) : (
          <>
            <div className={styles.memberEditor}>
              {group.members.map((m) => (
                <div key={m.id} className={styles.teamRow}>
                  <Avatar name={m.name} color={m.color} fg={m.fg} size="sm" />
                  <span className={styles.teamName}>
                    {m.name}
                    {m.id === me.id && <span className={styles.hint}> (you)</span>}
                  </span>
                  <span className={`${styles.pill} ${m.role === "admin" ? styles.pillOk : ""}`}>{m.role === "admin" ? "Admin" : "Member"}</span>
                </div>
              ))}
            </div>
            <p className={styles.fieldNote}>Only a group admin can invite people or change roles.</p>
          </>
        )}

        {pending.length > 0 && (
          <div className={styles.pendingList}>
            <h3>Waiting to join ({pending.length})</h3>
            {pending.map((inv) => (
              <div key={inv.id} className={styles.teamRow}>
                <span className={styles.pendingIcon}>
                  <Icon name="mail" size={14} />
                </span>
                <span className={styles.teamName}>
                  {inv.identifier}
                  <span className={styles.hint}>
                    {" "}
                    · {inv.role === "admin" ? "admin" : "member"} · invited by {inv.invitedById === me.id ? "you" : inv.invitedByName} {timeAgo(inv.at)}
                  </span>
                </span>
                {isAdmin && (
                  <button type="button" className={styles.iconClose} onClick={() => setPending((p) => p.filter((x) => x.id !== inv.id))} title="Cancel invite" aria-label={`Cancel invite to ${inv.identifier}`}>
                    <Icon name="x" size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        <div className={styles.modalActions}>
          <button type="button" className={styles.btnGhost} onClick={onCancel}>
            {isAdmin ? "Cancel" : "Close"}
          </button>
          {isAdmin && (
            <button type="submit" className={styles.btnPrimary}>
              {newInviteDrafts.length > 0 ? `Save & send ${newInviteDrafts.length === 1 ? "invite" : `${newInviteDrafts.length} invites`}` : "Save team"}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}

function InstagramModal({
  group,
  onSave,
  onCancel,
}: {
  group: Group;
  onSave: (accounts: InstagramAccount[]) => void;
  onCancel: () => void;
}) {
  const [handles, setHandles] = useState<string[]>(group.instagramAccounts.map((a) => a.handle));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSave(handles.map((h) => ({ id: `${slugify(h)}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`, handle: h })));
  };

  return (
    <div className={styles.overlay} onClick={onCancel}>
      <form className={styles.modal} onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h2>Instagram accounts</h2>
        <p className={styles.sub}>
          Accounts <b>{group.name}</b> can post to. You need at least one linked account to mark a post as posted.
        </p>
        <InstagramEditor handles={handles} setHandles={setHandles} />
        <div className={styles.modalActions}>
          <button type="button" className={styles.btnGhost} onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className={styles.btnPrimary}>
            Save
          </button>
        </div>
      </form>
    </div>
  );
}

function CreatePostModal({ onCreate, onCancel }: { onCreate: (name: string, when: string) => void; onCancel: () => void }) {
  const [name, setName] = useState("");
  const [when, setWhen] = useState("");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onCreate(name.trim(), when);
  };

  return (
    <div className={styles.overlay} onClick={onCancel}>
      <form className={styles.modal} onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <h2>New post</h2>
        <div className={styles.field}>
          <label htmlFor="pname">Post name</label>
          <input id="pname" className={styles.input} value={name} onChange={(e) => setName(e.target.value)} placeholder="Spring Lookbook" autoFocus />
        </div>
        <div className={styles.field}>
          <label htmlFor="pwhen">When</label>
          <input id="pwhen" className={styles.input} value={when} onChange={(e) => setWhen(e.target.value)} placeholder="Shot Nov 15, or Ongoing" />
        </div>
        <div className={styles.modalActions}>
          <button type="button" className={styles.btnGhost} onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className={styles.btnPrimary} disabled={!name.trim()}>
            Create post
          </button>
        </div>
      </form>
    </div>
  );
}

function sameLocation(a: PostitLocation, b: PostitLocation): boolean {
  if (!a || !b || a.screen !== b.screen) return false;
  return a.screen === "post" ? a.postId === b.postId && a.step === b.step : true;
}

function AppShell({
  user,
  group,
  screen,
  activePostId,
  menuOpen,
  liveCursors,
  onToggleLiveCursors,
  theme,
  onToggleTheme,
  onToggleMenu,
  onSwitchGroup,
  groups,
  onSelectGroup,
  onSignOut,
  onInvite,
  onOpenInstagram,
  onOpenPosts,
  onOpenPosted,
  onOpenActivity,
  onOpenMedia,
  onOpenPost,
  onNewPost,
  onAddMedia,
  onCreateFolder,
  onDeleteFolder,
  onMoveToFolder,
  onDeleteMedia,
  onUpdateDraft,
  onSetPosted,
  onSchedule,
  onDropPhotoOnPost,
  onDeletePost,
  onSendChat,
  onPoll,
  onTogglePin,
  recent,
  onReorderFeed,
}: {
  recent: Record<string, number>;
  onReorderFeed: (ids: string[]) => void;
  user: CurrentUser;
  group: Group;
  screen: Screen;
  activePostId: string | null;
  menuOpen: boolean;
  liveCursors: boolean;
  onToggleLiveCursors: () => void;
  theme: "dark" | "light";
  onToggleTheme: () => void;
  onToggleMenu: () => void;
  onSwitchGroup: () => void;
  groups: Group[];
  onSelectGroup: (id: string) => void;
  onSignOut: () => void;
  onInvite: () => void;
  onOpenInstagram: () => void;
  onOpenPosts: () => void;
  onOpenPosted: () => void;
  onOpenActivity: () => void;
  onOpenMedia: () => void;
  onOpenPost: (id: string) => void;
  onNewPost: () => void;
  onAddMedia: (files: FileList, folderId?: string | null) => void;
  onCreateFolder: (name: string, alsoCreatePost?: boolean) => void;
  onDeleteFolder: (folderId: string) => void;
  onMoveToFolder: (photoId: string, folderId: string | null) => void;
  onDeleteMedia: (photoId: string) => void;
  onUpdateDraft: (postId: string, fn: (draft: Draft) => Draft) => void;
  onSetPosted: (postId: string, posted: boolean) => void;
  onSchedule: (postId: string, scheduledFor: number) => void;
  onDropPhotoOnPost: (postId: string, photoId: string) => void;
  onDeletePost: (postId: string) => void;
  onSendChat: (text: string) => void;
  onPoll: (op: PollOp) => void;
  onTogglePin: (msgId: string) => void;
}) {
  const members = group.members;
  const first = user.name.trim().split(/\s+/)[0] || user.name;
  const activePost = group.posts.find((p) => p.id === activePostId) ?? null;
  const isAdmin = isMasterAdmin(user) || group.members.find((m) => m.id === user.id)?.role === "admin";
  const canPost = group.instagramAccounts.length > 0;

  const meMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (meMenuRef.current && !meMenuRef.current.contains(e.target as Node)) onToggleMenu();
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [menuOpen, onToggleMenu]);

  const [groupMenuOpen, setGroupMenuOpen] = useState(false);
  const groupMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!groupMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (groupMenuRef.current && !groupMenuRef.current.contains(e.target as Node)) setGroupMenuOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [groupMenuOpen]);

  const [cursors, setCursors] = useState<Record<string, { x: number; y: number; color: string; name: string; location: PostitLocation }>>({});
  const [myStep, setMyStep] = useState<{ postId: string; step: number } | null>(null);
  const myLocation: PostitLocation = useMemo(
    () =>
      screen === "post" && activePost && myStep && myStep.postId === activePost.id
        ? { screen, postId: activePost.id, step: myStep.step }
        : { screen },
    [screen, activePost, myStep]
  );
  const lastMousePos = useRef({ x: 0, y: 0 });
  const [feedOpen, setFeedOpen] = useState(false);
  const [feedAccountId, setFeedAccountId] = useState<string | null>(null);
  const feedAccount = group.instagramAccounts.find((a) => a.id === feedAccountId) ?? group.instagramAccounts[0];
  const mediaMap = new Map(group.media.map((m) => [m.id, m]));
  const coverOf = (post: PostCard): { photo: Photo | null; edit?: PhotoEdit; count: number } => {
    const slides = post.draft.slideIds.map((id) => mediaMap.get(id)).filter((p): p is Photo => !!p);
    return { photo: slides[0] ?? null, edit: slides[0] ? post.draft.edits?.[slides[0].id] : undefined, count: slides.length };
  };
  const belongsToFeed = (post: PostCard) => !feedAccount || !post.draft.instagramAccountId || post.draft.instagramAccountId === feedAccount.id;
  const orderIds = group.feedOrder ?? [];
  const feedQueue: FeedTile[] = group.posts
    .filter((p) => !p.posted && p.draft.slideIds.length > 0 && belongsToFeed(p))
    .sort((a, b) => {
      const ia = orderIds.indexOf(a.id);
      const ib = orderIds.indexOf(b.id);
      return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
    })
    .map((p) => ({ id: p.id, kind: "draft", name: p.name, ...coverOf(p), ready: p.ready > 0 && p.pending === 0 }));
  const feedPosted: FeedTile[] = [
    ...group.posts
      .filter((p) => p.posted && belongsToFeed(p))
      .sort((a, b) => (b.postedAt ?? 0) - (a.postedAt ?? 0))
      .map((p) => ({ id: p.id, kind: "posted" as const, name: p.name, ...coverOf(p) })),
    ...(group.feedHistory ?? []).map((h) => ({
      id: h.id,
      kind: "past" as const,
      name: h.name,
      photo: { id: h.id, name: h.name, url: h.url, tone: h.tone, uploadedBy: "" },
      edit: h.edit,
      count: h.count,
    })),
  ];
  const lastCursorSent = useRef(0);

  const cursorSocket = usePartySocket({
    host: process.env.NEXT_PUBLIC_PARTYKIT_HOST ?? "localhost:8788",
    party: "postit",
    room: `insync-${group.id}`,
    enabled: liveCursors,
    onOpen() {
      cursorSocket.send(JSON.stringify({ type: "join", name: user.name, color: user.color }));
    },
    onMessage(event) {
      const msg: PostitServerMessage = JSON.parse(event.data);
      if (msg.type === "presence") {
        const ids = new Set(msg.players.map((p) => p.id));
        setCursors((prev) => {
          const next: typeof prev = {};
          for (const [id, c] of Object.entries(prev)) if (ids.has(id)) next[id] = c;
          return next;
        });
      } else if (msg.type === "cursor") {
        setCursors((prev) => ({
          ...prev,
          [msg.playerId]: { x: msg.x, y: msg.y, color: msg.color, name: msg.name, location: msg.location },
        }));
      }
    },
  });

  useEffect(() => {
    if (!liveCursors) return;
    const handleMove = (e: MouseEvent) => {
      lastMousePos.current = { x: e.clientX, y: e.clientY };
      const now = Date.now();
      if (now - lastCursorSent.current < 40) return;
      lastCursorSent.current = now;
      cursorSocket.send(JSON.stringify({ type: "cursor", x: e.clientX, y: e.clientY, location: myLocation }));
    };
    window.addEventListener("mousemove", handleMove);
    return () => window.removeEventListener("mousemove", handleMove);
  }, [liveCursors, cursorSocket, myLocation]);

  // Re-announce position as soon as the step/post changes, so teammates
  // don't wait for the next mouse move to see you appear or disappear.
  useEffect(() => {
    if (!liveCursors) return;
    cursorSocket.send(JSON.stringify({ type: "cursor", x: lastMousePos.current.x, y: lastMousePos.current.y, location: myLocation }));
  }, [liveCursors, cursorSocket, myLocation]);

  const handleToggleLiveCursors = () => {
    if (liveCursors) setCursors({});
    onToggleLiveCursors();
  };

  return (
    <div className={styles.shell}>
      <header className={styles.top}>
        <button type="button" className={styles.logoBtn} onClick={onOpenPosts} title="Back to drafts" aria-label="InSync, back to drafts">
          <Logo variant="mark" height={44} />
        </button>
        <div className={styles.groupBarWrap} ref={groupMenuRef}>
          <button type="button" className={styles.groupBar} onClick={() => setGroupMenuOpen((v) => !v)} title="Switch group" aria-expanded={groupMenuOpen}>
            <span className={styles.groupBarIcon} style={{ "--c": group.color, "--cf": inkOn(group.color) } as CSSProperties}>
              {initials(group.name)}
            </span>
            <span className={styles.groupBarText}>
              <b>
                {group.name} {/team$/i.test(group.name) ? "" : <em>creative team</em>}
              </b>
              <small>{primaryHandle(group)}</small>
            </span>
            <span className={styles.groupBarChev} aria-hidden="true">
              <Icon name="chev" size={16} />
            </span>
          </button>
          {groupMenuOpen && (
            <div className={`${styles.menu} ${styles.groupBarMenu}`}>
              <div className={styles.mh}>Your groups</div>
              {groups.map((g) => (
                <button
                  key={g.id}
                  onClick={() => {
                    setGroupMenuOpen(false);
                    if (g.id !== group.id) onSelectGroup(g.id);
                  }}
                  aria-current={g.id === group.id || undefined}
                >
                  <span className={styles.groupBarIcon} style={{ "--c": g.color, "--cf": inkOn(g.color) } as CSSProperties}>
                    {initials(g.name)}
                  </span>
                  {g.name}
                  {g.id === group.id && <small>Current</small>}
                </button>
              ))}
              <hr />
              <button
                onClick={() => {
                  setGroupMenuOpen(false);
                  onSwitchGroup();
                }}
              >
                <Icon name="layers" size={14} /> Back to home
              </button>
            </div>
          )}
        </div>
        <div id="insync-top-title" className={styles.topTitle} />
        <div className={styles.teamBar}>
          <div className={styles.presence}>
            {members
              .filter((p) => p.id !== user.id)
              .map((p) => (
                <span key={p.id} className={styles.presenceBtn} title={`${p.name} · ${p.role === "admin" ? "Admin" : "Team member"}`}>
                  <Avatar name={p.name} color={p.color} fg={p.fg} />
                </span>
              ))}
            <button className={styles.presenceAdd} title="Invite teammates" aria-label="Invite teammates" onClick={onInvite}>
              <Icon name="plus" size={13} />
            </button>
          </div>
          <span className={styles.teamDivider} aria-hidden="true" />
          <div className={styles.meWrap} ref={meMenuRef}>
            <button className={styles.mebtn} aria-expanded={menuOpen} onClick={onToggleMenu}>
              <Avatar name={user.name} color={user.color} />
              <span>
                <b>{first}</b>
                <small>{isAdmin ? "Admin" : "Team member"}</small>
              </span>
              <Icon name="chev" size={14} />
            </button>
            {menuOpen && (
              <div className={styles.menu}>
                <div className={styles.mh}>
                  <b>{user.name}</b>
                  <span>{user.instagram || user.email || user.username}</span>
                  <span>
                    {isAdmin ? "Admin" : "Team member"} in {group.name}
                  </span>
                </div>
                <button onClick={onSwitchGroup}>
                  <Icon name="layers" size={14} /> Switch group
                </button>
                <button onClick={onOpenInstagram}>
                  <Icon name="instagram" size={14} /> Linked Instagram accounts
                </button>
                <button onClick={handleToggleLiveCursors}>
                  <Icon name="cursor" size={14} />
                  Live cursors
                  <small>{liveCursors ? "On" : "Off"}</small>
                </button>
                <button onClick={onToggleTheme}>
                  <Icon name={theme === "dark" ? "moon" : "sun"} size={14} />
                  Appearance
                  <small>{theme === "dark" ? "Dark" : "Light"}</small>
                </button>
                <hr />
                <button onClick={onSignOut}>Sign out</button>
              </div>
            )}
          </div>
        </div>
        <button type="button" className={styles.igTop} onClick={() => setFeedOpen(true)} title="See how your Instagram feed will look" aria-label="Instagram feed preview">
          <Icon name="grid" size={28} />
        </button>
      </header>

      <div className={styles.body}>
        <nav className={styles.irail} aria-label="Workspace">
          {(
            [
              ["posts", "folder", "Drafts", onOpenPosts],
              ["media", "image", "Media", onOpenMedia],
              ["posted", "check", "Posted", onOpenPosted],
              ["activity", "clock", "Activity", onOpenActivity],
            ] as const
          ).map(([key, icon, label, go]) => (
            <button key={key} className={`${styles.ib} ${screen === key ? styles.ibOn : ""}`} onClick={go} aria-label={label} aria-current={screen === key ? "page" : undefined}>
              <Icon name={icon} size={21} />
              <span className={styles.ibTip}>{label}</span>
            </button>
          ))}
          <span className={styles.ibSpacer} aria-hidden="true" />
          <button className={styles.ib} onClick={onOpenInstagram} aria-label="Instagram accounts" title="Instagram accounts">
            <Icon name="instagram" size={21} />
            <span className={styles.ibTip}>Instagram</span>
          </button>
        </nav>

        <main className={styles.main}>
          {screen === "posts" && (
            <PostsGrid
              recent={recent}
              group={group}
              members={members}
              view="active"
              isAdmin={isAdmin}
              onOpenPost={onOpenPost}
              onNewPost={onNewPost}
              onDropPhoto={onDropPhotoOnPost}
              onDeletePost={onDeletePost}
            />
          )}
          {screen === "posted" && (
            <PostsGrid
              recent={recent}
              group={group}
              members={members}
              view="posted"
              isAdmin={isAdmin}
              onOpenPost={onOpenPost}
              onNewPost={onNewPost}
              onDropPhoto={onDropPhotoOnPost}
              onDeletePost={onDeletePost}
            />
          )}
          {screen === "activity" && <ActivityPanel group={group} />}
          {screen === "media" && (
            <MediaPage
              group={group}
              onAddMedia={onAddMedia}
              onCreateFolder={onCreateFolder}
              onDeleteFolder={onDeleteFolder}
              onMoveToFolder={onMoveToFolder}
              onAddToPost={onDropPhotoOnPost}
              onDeleteMedia={onDeleteMedia}
            />
          )}
          {screen === "post" && activePost && (
            <PostDetail
              key={activePost.id}
              group={group}
              post={activePost}
              me={user}
              isAdmin={isAdmin}
              canPost={canPost}
              onAddMedia={onAddMedia}
              onUpdateDraft={(fn) => onUpdateDraft(activePost.id, fn)}
              onSetPosted={(posted) => onSetPosted(activePost.id, posted)}
              onSchedule={(scheduledFor) => onSchedule(activePost.id, scheduledFor)}
              onDropPhoto={(photoId) => onDropPhotoOnPost(activePost.id, photoId)}
              onDeleteMedia={onDeleteMedia}
              onOpenInstagram={onOpenInstagram}
              onBack={onOpenPosts}
              onStepChange={setMyStep}
            />
          )}
        </main>
      </div>

      <ChatBubble key={group.id} group={group} meId={user.id} onSend={onSendChat} onPoll={onPoll} onTogglePin={onTogglePin} />

      {feedOpen && (
        <FeedPlanner
          handle={feedAccount?.handle ?? "Not linked"}
          accounts={group.instagramAccounts.map((a) => a.handle)}
          onPickAccount={(h) => setFeedAccountId(group.instagramAccounts.find((a) => a.handle === h)?.id ?? null)}
          displayName={`${group.name}`}
          color={group.color}
          queue={feedQueue}
          posted={feedPosted}
          onReorder={(ids) => onReorderFeed([...ids, ...orderIds.filter((id) => !ids.includes(id))])}
          onOpenDraft={(id) => {
            setFeedOpen(false);
            onOpenPost(id);
          }}
          onClose={() => setFeedOpen(false)}
          onManageAccounts={() => {
            setFeedOpen(false);
            onOpenInstagram();
          }}
        />
      )}

      {liveCursors && (
        <div className={styles.cursorLayer}>
          {Object.entries(cursors)
            .filter(([, c]) => sameLocation(myLocation, c.location))
            .map(([id, c]) => (
              <div key={id} className={styles.remoteCursor} style={{ left: c.x, top: c.y }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill={c.color} stroke="#fff" strokeWidth={1.2}>
                  <path d="M4 4l7.07 17 2.51-7.39L21 11.07z" />
                </svg>
                <span className={styles.remoteCursorLabel} style={{ background: c.color }}>
                  {c.name}
                </span>
              </div>
            ))}
        </div>
      )}
    </div>
  );
}


function ChatBubble({
  group,
  meId,
  onSend,
  onPoll,
  onTogglePin,
}: {
  group: Group;
  meId: string;
  onSend: (text: string) => void;
  onPoll: (op: PollOp) => void;
  onTogglePin: (msgId: string) => void;
}) {
  const pinned = group.chat.filter((m) => m.pinned);
  const [open, setOpen] = useState(false);
  const [seenCount, setSeenCount] = useState(group.chat.length);
  const [text, setText] = useState("");
  // poll composer: null when closed, otherwise the choices being written
  const [choices, setChoices] = useState<string[] | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const firstChoiceRef = useRef<HTMLInputElement>(null);

  if (open && seenCount !== group.chat.length) {
    setSeenCount(group.chat.length);
  }

  const unread = open ? 0 : Math.max(0, group.chat.length - seenCount);

  // keep the newest message in view
  useEffect(() => {
    if (open) listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [open, group.chat.length]);

  const toggle = () => {
    setOpen((v) => {
      const next = !v;
      if (next) setSeenCount(group.chat.length);
      return next;
    });
  };

  const filled = (choices ?? []).map((c) => c.trim()).filter(Boolean);
  const canSend = choices ? filled.length >= 2 : !!text.trim();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!canSend) return;
    if (choices) {
      onPoll({ kind: "create", question: text, options: filled });
      setChoices(null);
    } else onSend(text);
    setText("");
  };

  const openPoll = () => {
    if (choices) {
      setChoices(null);
      return;
    }
    setChoices(["", "", ""]);
    window.setTimeout(() => firstChoiceRef.current?.focus(), 0);
  };

  // typing in the last choice adds another empty one (up to 8), like iMessage
  const editChoice = (i: number, v: string) =>
    setChoices((cs) => {
      if (!cs) return cs;
      const next = cs.map((c, j) => (j === i ? v : c));
      if (i === next.length - 1 && v.trim() && next.length < 8) next.push("");
      return next;
    });

  return (
    <div className={styles.chatWidget}>
      {open && (
        <div className={styles.chatPopup}>
          <div className={styles.chatPopupHead}>
            <b>{group.name} chat</b>
            <button className={styles.iconClose} onClick={() => setOpen(false)} title="Close">
              <Icon name="x" size={16} />
            </button>
          </div>
          {pinned.length > 0 && (
            <div className={styles.chatPinnedBar}>
              {pinned.map((m) => (
                <div key={m.id} className={styles.chatPinnedItem}>
                  <Icon name="pin" size={12} />
                  <b>{m.authorId === meId ? "You" : m.authorName}</b>
                  <span className={styles.chatPinnedText}>{m.text || "Poll"}</span>
                  <button type="button" className={styles.chatPinnedUnpin} onClick={() => onTogglePin(m.id)} title="Unpin message" aria-label="Unpin message">
                    <Icon name="x" size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}
          <div ref={listRef} className={styles.chatPopupList}>
            {group.chat.length === 0 ? (
              <p className={styles.hint}>No messages yet. Say hello.</p>
            ) : (
              group.chat.map((m) => (
                <div key={m.id} className={styles.chatPopupMsg}>
                  <Avatar name={m.authorName} color={m.color} fg={m.fg} size="sm" />
                  <div className={styles.chatPopupBody}>
                    <div className={styles.chatPopupMeta}>
                      <b>{m.authorId === meId ? "You" : m.authorName}</b>
                      <span className={styles.hint}>{timeAgo(m.at)}</span>
                      <button
                        type="button"
                        className={`${styles.chatPinBtn} ${m.pinned ? styles.chatPinBtnOn : ""}`}
                        onClick={() => onTogglePin(m.id)}
                        title={m.pinned ? "Unpin message" : "Pin message"}
                        aria-label={m.pinned ? "Unpin message" : "Pin message"}
                      >
                        <Icon name="pin" size={12} />
                      </button>
                    </div>
                    {m.text && <p>{m.text}</p>}
                    {m.poll && <ChatPoll msg={m} group={group} meId={meId} onPoll={onPoll} />}
                  </div>
                </div>
              ))
            )}
          </div>
          <form className={`${styles.chatPopupInputRow} ${choices ? styles.chatPollMode : ""}`} onSubmit={submit}>
            {choices && (
              <div className={styles.pollDraft}>
                <button type="button" className={styles.pollDraftX} onClick={() => setChoices(null)} aria-label="Cancel poll" title="Cancel poll">
                  <Icon name="x" size={12} />
                </button>
                {choices.map((c, i) => (
                  <input
                    key={i}
                    ref={i === 0 ? firstChoiceRef : undefined}
                    className={styles.pollDraftChoice}
                    value={c}
                    onChange={(e) => editChoice(i, e.target.value)}
                    placeholder={`Choice ${i + 1}`}
                    aria-label={`Choice ${i + 1}`}
                    maxLength={80}
                  />
                ))}
              </div>
            )}
            <div className={styles.chatPopupSendRow}>
              <button
                type="button"
                className={`${styles.chatPollBtn} ${choices ? styles.chatPollBtnOn : ""}`}
                onClick={openPoll}
                aria-pressed={!!choices}
                title={choices ? "Cancel poll" : "Create a poll"}
                aria-label={choices ? "Cancel poll" : "Create a poll"}
              >
                <Icon name="poll" size={16} />
              </button>
              <input
                className={styles.input}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={choices ? "Add a question or send" : "Message the group…"}
              />
              <button type="submit" className={styles.btnSm} disabled={!canSend} title={choices ? "Send poll" : "Send"}>
                <Icon name="send" size={14} />
              </button>
            </div>
          </form>
        </div>
      )}
      <button className={styles.chatFab} onClick={toggle} title="Chat">
        <Icon name={open ? "x" : "chat"} size={22} />
        {unread > 0 && <span className={styles.chatBadge}>{unread}</span>}
      </button>
    </div>
  );
}

function ChatPoll({ msg, group, meId, onPoll }: { msg: ChatMessage; group: Group; meId: string; onPoll: (op: PollOp) => void }) {
  const [adding, setAdding] = useState(false);
  const [newChoice, setNewChoice] = useState("");
  const options = msg.poll?.options ?? [];
  const total = options.reduce((n, o) => n + o.votes.length, 0);
  const memberById = new Map(group.members.map((m) => [m.id, m]));
  const addChoice = (e: FormEvent) => {
    e.preventDefault();
    if (newChoice.trim()) onPoll({ kind: "addChoice", msgId: msg.id, text: newChoice });
    setNewChoice("");
    setAdding(false);
  };
  return (
    <div className={styles.poll}>
      {options.map((o) => {
        const mine = o.votes.includes(meId);
        const share = total ? o.votes.length / total : 0;
        return (
          <button
            key={o.id}
            type="button"
            className={`${styles.pollOpt} ${mine ? styles.pollOptMine : ""}`}
            style={{ "--share": `${share * 100}%` } as CSSProperties}
            onClick={() => onPoll({ kind: "vote", msgId: msg.id, optionId: o.id })}
            aria-pressed={mine}
          >
            <span className={styles.pollOptText}>{o.text}</span>
            {o.votes.length > 0 && (
              <span className={styles.pollVoters} title={o.votes.map((v) => (v === meId ? "You" : memberById.get(v)?.name ?? "Someone")).join(", ")}>
                {o.votes.slice(0, 3).map((v) => {
                  const m = memberById.get(v);
                  return <Avatar key={v} name={m?.name ?? "?"} color={m?.color ?? "#888"} fg={m?.fg} size="sm" />;
                })}
                {o.votes.length > 3 && <small>+{o.votes.length - 3}</small>}
              </span>
            )}
            <span className={styles.pollCheck} aria-hidden="true">
              {mine && <Icon name="check" size={12} />}
            </span>
          </button>
        );
      })}
      {adding ? (
        <form className={styles.pollAddForm} onSubmit={addChoice}>
          <input className={styles.input} value={newChoice} onChange={(e) => setNewChoice(e.target.value)} placeholder="New choice" autoFocus maxLength={80} onBlur={() => !newChoice.trim() && setAdding(false)} />
          <button type="submit" className={styles.btnSm} disabled={!newChoice.trim()}>
            Add
          </button>
        </form>
      ) : (
        <button type="button" className={styles.pollAdd} onClick={() => setAdding(true)}>
          Add Choice
        </button>
      )}
    </div>
  );
}

function ActivityPanel({ group }: { group: Group }) {
  return (
    <div className={styles.home}>
      <h1>{group.name} · Activity</h1>
      <p>What&rsquo;s happened recently in {group.name}.</p>
      {group.activity.length === 0 ? (
        <div className={styles.emptyBlock}>
          <p>Nothing yet.</p>
        </div>
      ) : (
        <ul className={styles.activityList}>
          {group.activity.map((it) => (
            <li key={it.id} className={styles.activityRow}>
              <Avatar name={it.actorName} color={it.color} fg={it.fg} size="sm" />
              <span className={styles.activityIcon}>
                <Icon name={it.icon} size={14} />
              </span>
              <span className={styles.activityText}>
                <b>{it.actorName}</b> {it.verb}
                {it.target ? (
                  <>
                    {" "}
                    <b>{it.target}</b>
                  </>
                ) : null}
              </span>
              <span className={styles.activityTime}>{timeAgo(it.at)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function postedLabel(postedAt: number | null): string {
  if (!postedAt) return "Posted";
  return `Posted ${new Date(postedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
}

function scheduledLabel(scheduledFor: number): string {
  return `Scheduled ${new Date(scheduledFor).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
}

function toDatetimeLocal(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function PostsGrid({
  group,
  members,
  view,
  isAdmin,
  recent,
  onOpenPost,
  onNewPost,
  onDropPhoto,
  onDeletePost,
}: {
  group: Group;
  members: Member[];
  view: "active" | "posted";
  isAdmin: boolean;
  recent: Record<string, number>;
  onOpenPost: (id: string) => void;
  onNewPost: () => void;
  onDropPhoto: (postId: string, photoId: string) => void;
  onDeletePost: (postId: string) => void;
}) {
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const indexOf = new Map(group.posts.map((p, i) => [p.id, i]));
  const posts = group.posts
    .filter((p) => (view === "posted" ? p.posted : !p.posted))
    .sort((a, b) =>
      view === "posted"
        ? (b.postedAt ?? 0) - (a.postedAt ?? 0)
        : (recent[b.id] ?? 0) - (recent[a.id] ?? 0) || (indexOf.get(b.id) ?? 0) - (indexOf.get(a.id) ?? 0)
    );
  const mediaById = new Map(group.media.map((m) => [m.id, m]));
  void members;

  return (
    <div className={`${styles.home} ${view === "active" ? styles.gridOn : ""}`}>
      <div className={styles.homeHead}>
        <h1>{view === "posted" ? <>Posted</> : <>Your <em>drafts</em></>}</h1>
      </div>
      {posts.length === 0 && view === "posted" ? (
        <div className={styles.emptyBlock}>
          <p>Nothing posted yet.</p>
        </div>
      ) : (
        <div className={styles.pgrid}>
          {view === "active" && (
            <button className={`${styles.pc} ${styles.pcNew}`} onClick={onNewPost} aria-label="New post" title="New post">
              <span className={styles.pcNewIcon}>
                <Icon name="plus" size={30} />
              </span>
            </button>
          )}
          {posts.map((post) => {
            const slidePhotos = post.draft.slideIds.map((id) => mediaById.get(id)).filter((p): p is Photo => !!p);
            const cover = slidePhotos[0] ?? null;
            const editors = [...new Set(slidePhotos.map((p) => p.uploadedBy))];
            return (
              <div key={post.id} className={styles.cardWrap}>
                <button
                  className={`${styles.pc} ${dragOverId === post.id ? styles.pcDrop : ""}`}
                  onClick={() => onOpenPost(post.id)}
                  aria-label={`${post.name}, ${slidePhotos.length} ${slidePhotos.length === 1 ? "photo" : "photos"}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOverId(post.id);
                  }}
                  onDragLeave={() => setDragOverId((id) => (id === post.id ? null : id))}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOverId(null);
                    const id = e.dataTransfer.getData("text/plain");
                    if (id) onDropPhoto(post.id, id);
                  }}
                >
                  {cover ? (
                    <EditedPhoto photo={cover} edit={post.draft.edits?.[cover.id]} fill />
                  ) : (
                    <span className={styles.pcEmpty}>
                      <Icon name="image" size={26} />
                      Drop photos here
                    </span>
                  )}
                  {slidePhotos.length > 1 && (
                    <span className={styles.pcMulti} title={`${slidePhotos.length} photos`}>
                      <Icon name="layers" size={13} /> {slidePhotos.length}
                    </span>
                  )}
                  {post.scheduledFor && !post.posted && (
                    <span className={styles.pcSched}>
                      <Icon name="clock" size={11} /> {scheduledLabel(post.scheduledFor)}
                    </span>
                  )}
                  <span className={styles.pcHover}>
                    <b>{post.name}</b>
                    <small>
                      {post.posted ? postedLabel(post.postedAt) : post.date}
                      {editors.length ? ` · ${editors.map((n) => n.split(/\s+/)[0]).join(", ")}` : ""}
                    </small>
                  </span>
                </button>
                {isAdmin && confirmDelete !== post.id && (
                  <button
                    className={styles.cardDelete}
                    title="Delete post"
                    aria-label={`Delete ${post.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setConfirmDelete(post.id);
                    }}
                  >
                    <Icon name="x" size={12} />
                  </button>
                )}
                {confirmDelete === post.id && (
                  <div className={styles.cardConfirm} role="alertdialog" aria-label={`Delete ${post.name}?`}>
                    <b>Delete “{post.name}”?</b>
                    <span>This can&rsquo;t be undone.</span>
                    <div>
                      <button type="button" className={styles.btnGhost2} onClick={() => setConfirmDelete(null)} autoFocus>
                        Keep
                      </button>
                      <button
                        type="button"
                        className={styles.btnDanger}
                        onClick={() => {
                          setConfirmDelete(null);
                          onDeletePost(post.id);
                        }}
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function VotePair({
  ups,
  downs,
  mine,
  onUp,
  onDown,
  row,
}: {
  ups: number;
  downs: number;
  mine?: Vote;
  onUp: () => void;
  onDown: () => void;
  row?: boolean;
}) {
  return (
    <div className={`${styles.votePair} ${row ? styles.votePairRow : ""}`}>
      <button
        type="button"
        className={`${styles.vBtn} ${styles.vUp} ${mine === "up" ? styles.vOn : ""}`}
        onClick={(e) => {
          e.stopPropagation();
          onUp();
        }}
        aria-pressed={mine === "up"}
        aria-label={`Thumbs up, ${ups}`}
      >
        <Icon name="up" size={16} /> {ups}
      </button>
      <button
        type="button"
        className={`${styles.vBtn} ${styles.vDown} ${mine === "down" ? styles.vOn : ""}`}
        onClick={(e) => {
          e.stopPropagation();
          onDown();
        }}
        aria-pressed={mine === "down"}
        aria-label={`Thumbs down, ${downs}`}
      >
        <Icon name="down" size={16} /> {downs}
      </button>
    </div>
  );
}

function PostDetail({
  group,
  post,
  me,
  isAdmin,
  canPost,
  onAddMedia,
  onUpdateDraft,
  onSetPosted,
  onSchedule,
  onDropPhoto,
  onDeleteMedia,
  onOpenInstagram,
  onBack,
  onStepChange,
}: {
  onBack: () => void;
  group: Group;
  post: PostCard;
  me: CurrentUser;
  isAdmin: boolean;
  canPost: boolean;
  onAddMedia: (files: FileList, folderId?: string | null) => void;
  onUpdateDraft: (fn: (draft: Draft) => Draft) => void;
  onSetPosted: (posted: boolean) => void;
  onSchedule: (scheduledFor: number) => void;
  onDropPhoto: (photoId: string) => void;
  onDeleteMedia: (photoId: string) => void;
  onOpenInstagram: () => void;
  onStepChange: (step: { postId: string; step: number } | null) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [slidesDragOver, setSlidesDragOver] = useState(false);
  const [dragOverSlideId, setDragOverSlideId] = useState<string | null>(null);
  const [step, setStep] = useState<PostStep>(post.posted ? 3 : 0);
  const [maxStep, setMaxStep] = useState<PostStep>(post.posted ? 3 : 0);
  useEffect(() => {
    onStepChange({ postId: post.id, step });
  }, [post.id, step, onStepChange]);
  useEffect(() => () => onStepChange(null), [onStepChange]);
  const [publishing, setPublishing] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [mode, setMode] = useState<"now" | "later">(post.scheduledFor ? "later" : "now");
  const [scheduleAt, setScheduleAt] = useState(() => toDatetimeLocal(post.scheduledFor ?? Date.now() + 60 * 60000));
  const topRef = useRef<HTMLDivElement>(null);
  // the post only renders after sign-in on the client, so the top bar's slot already exists
  const [titleSlot] = useState<HTMLElement | null>(() => (typeof document === "undefined" ? null : document.getElementById("insync-top-title")));
  useEffect(() => () => songPlayer.stop(), []);
  const voterKey = me.id;
  const members = group.members;
  const threshold = Math.max(1, Math.ceil(members.length / 2));

  const pool = groupMediaPool(group);
  const mediaById = new Map(pool.map((p) => [p.id, p]));

  const slideIds = post.draft.slideIds;
  const slides = slideIds.map((id) => mediaById.get(id)).filter((p): p is Photo => !!p);

  const removeSlide = (id: string) => onUpdateDraft((draft) => ({ ...draft, slideIds: draft.slideIds.filter((x) => x !== id) }));

  const moveSlideBefore = (draggedId: string, targetId: string) => {
    if (draggedId === targetId) return;
    onUpdateDraft((draft) => {
      if (!draft.slideIds.includes(draggedId)) return draft;
      const ids = draft.slideIds.filter((id) => id !== draggedId);
      const targetIndex = ids.indexOf(targetId);
      if (targetIndex === -1) return draft;
      ids.splice(targetIndex, 0, draggedId);
      return { ...draft, slideIds: ids };
    });
  };

  const setVote = (photoId: string, voter: string, vote: Vote) => {
    onUpdateDraft((draft) => {
      const current = draft.votes[photoId]?.[voter];
      const forPhoto = { ...(draft.votes[photoId] ?? {}) };
      if (current === vote) delete forPhoto[voter];
      else forPhoto[voter] = vote;
      return { ...draft, votes: { ...draft.votes, [photoId]: forPhoto } };
    });
  };

  const credits: string[] = [];
  for (const photo of slides) if (!credits.includes(photo.uploadedBy)) credits.push(photo.uploadedBy);
  const inCount = slides.filter((photo) => {
    const voteMap = post.draft.votes[photo.id] ?? {};
    const ups = Object.values(voteMap).filter((v) => v === "up").length;
    return ups >= threshold;
  }).length;

  const accounts = group.instagramAccounts;
  const selectedAccount = accounts.find((a) => a.id === post.draft.instagramAccountId) ?? accounts[0];
  const handle = selectedAccount?.handle ?? primaryHandle(group);

  const canGoTo = (i: PostStep) => i === 0 || (slides.length > 0 && i <= maxStep + 1);
  const [leaving, setLeaving] = useState<{ step: PostStep; dir: number } | null>(null);
  const [enterDir, setEnterDir] = useState(1);
  const leaveTimer = useRef<number | null>(null);
  useEffect(() => () => {
    if (leaveTimer.current) window.clearTimeout(leaveTimer.current);
  }, []);
  const goTo = (i: PostStep) => {
    if (!canGoTo(i) || i === step) return;
    const dir = i > step ? 1 : -1;
    setLeaving({ step, dir });
    setEnterDir(dir);
    setStep(i);
    setMaxStep((m) => (i > m ? i : m));
    topRef.current?.closest("main")?.scrollTo({ top: 0 });
    if (leaveTimer.current) window.clearTimeout(leaveTimer.current);
    leaveTimer.current = window.setTimeout(() => setLeaving(null), 900);
  };
  const stepDone = (i: PostStep) => (i === 3 ? post.posted : i < maxStep && (i !== 0 || slides.length > 0));

  const shareBlocked = !isAdmin
    ? "Only admins can post"
    : !canPost
      ? "Link an Instagram account first"
      : slides.length === 0
        ? "Add at least one photo first"
        : mode === "later" && !Number.isFinite(new Date(scheduleAt).getTime())
          ? "Pick a date and time"
          : "";

  const share = () => {
    setConfirmOpen(false);
    if (shareBlocked) return;
    if (mode === "later") onSchedule(new Date(scheduleAt).getTime());
    else setPublishing(true);
  };

  const renderStep = (s: PostStep) => (
    <>
        {s === 0 && (
          <>
        <div className={styles.postLayout}>
          <aside className={styles.photosPanel}>
            <div className={styles.panelHead}>
              <h3>Photos</h3>
              <button className={styles.btnGhost2} onClick={() => fileRef.current?.click()}>
                <Icon name="plus" size={14} /> Add
              </button>
            </div>
            {pool.length === 0 ? (
              <p className={styles.emptyTray}>No photos yet. Add some to get started.</p>
            ) : (
              <div className={styles.drawerGrid}>
                {pool.map((photo) => {
                  const included = slideIds.includes(photo.id);
                  return (
                    <div
                      key={photo.id}
                      className={`${styles.trayThumb} ${included ? styles.trayThumbOn : ""}`}
                      draggable
                      onDragStart={(e) => e.dataTransfer.setData("text/plain", photo.id)}
                      title={photo.name}
                    >
                      <PhotoThumb photo={photo} />
                      <span className={styles.trayTag}>{photo.uploadedBy.split(/\s+/)[0]}</span>
                      {included && (
                        <span className={styles.trayCheck} title="In the carousel">
                          <Icon name="check" size={12} />
                        </span>
                      )}
                      <button
                        type="button"
                        className={styles.mediaDelete}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (window.confirm("Delete this photo? This can't be undone.")) onDeleteMedia(photo.id);
                        }}
                        title="Delete photo"
                        aria-label={`Delete photo ${photo.name}`}
                      >
                        <Icon name="x" size={12} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </aside>

          <section
            className={styles.carouselPanel}
            onDragOver={(e) => {
              e.preventDefault();
              setSlidesDragOver(true);
            }}
            onDragLeave={() => setSlidesDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setSlidesDragOver(false);
              const id = e.dataTransfer.getData("text/plain");
              if (id) onDropPhoto(id);
            }}
          >
            <div className={styles.carouselHead}>
              <h3>Carousel</h3>
              <span className={styles.ruleChip} title={`A photo is in once it has ${threshold} thumbs up`}>
                <Icon name="up" size={13} /> {threshold} = in
              </span>
            </div>
            <div className={`${styles.carouselGrid} ${slidesDragOver ? styles.slideDropOver : ""}`}>
              <div className={styles.dropHere}>
                <Icon name="plus" size={20} />
                {slides.length === 0 && <span>Drag a photo here to add it</span>}
              </div>
              {slides.map((photo) => {
                const voteMap = post.draft.votes[photo.id] ?? {};
                const ups = Object.values(voteMap).filter((v) => v === "up").length;
                const downs = Object.values(voteMap).filter((v) => v === "down").length;
                const isIn = ups >= threshold;
                return (
                  <div
                    key={photo.id}
                    className={`${styles.voteCard} ${dragOverSlideId === photo.id ? styles.voteCardDragOver : ""}`}
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData("text/plain", photo.id)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setDragOverSlideId(photo.id);
                    }}
                    onDragLeave={() => setDragOverSlideId((id) => (id === photo.id ? null : id))}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setDragOverSlideId(null);
                      setSlidesDragOver(false);
                      const draggedId = e.dataTransfer.getData("text/plain");
                      if (!draggedId || draggedId === photo.id) return;
                      if (slideIds.includes(draggedId)) moveSlideBefore(draggedId, photo.id);
                      else onDropPhoto(draggedId);
                    }}
                  >
                    <div className={`${styles.voteCardMedia} ${isIn ? styles.voteCardIn : ""}`}>
                      <PhotoThumb photo={photo} />
                      {isIn && <span className={styles.inBadge}>In</span>}
                      <button className={styles.slideRemove} onClick={() => removeSlide(photo.id)} title="Remove">
                        <Icon name="x" size={12} />
                      </button>
                    </div>
                    <VotePair
                      ups={ups}
                      downs={downs}
                      mine={voteMap[voterKey]}
                      onUp={() => setVote(photo.id, voterKey, "up")}
                      onDown={() => setVote(photo.id, voterKey, "down")}
                      row
                    />
                  </div>
                );
              })}
            </div>
          </section>
        </div>

          </>
        )}

        {s === 1 && (
          <div className={styles.gridOn}>
          <EditStep
            key={slides.map((p) => p.id).join(",")}
            slides={slides}
            ratioMode={post.draft.ratio ?? "4:5"}
            edits={post.draft.edits ?? {}}
            onCommit={({ ratio, edits }) => onUpdateDraft((draft) => ({ ...draft, ratio, edits: { ...(draft.edits ?? {}), ...edits } }))}
          />
          </div>
        )}

        {s === 2 && <DetailsStep group={group} post={post} slides={slides} onUpdateDraft={onUpdateDraft} onOpenInstagram={onOpenInstagram} />}

        {s === 3 && !isAdmin && <AdminReviewNotice group={group} post={post} slides={slides} handle={handle} />}

        {s === 3 && isAdmin && (
          <ReviewStep
            group={group}
            post={post}
            slides={slides}
            handle={handle}
            credits={credits}
            inCount={inCount}
            threshold={threshold}
            mode={mode}
            setMode={setMode}
            scheduleAt={scheduleAt}
            setScheduleAt={setScheduleAt}
            onEdit={goTo}
            onUpdateDraft={onUpdateDraft}
            onOpenInstagram={onOpenInstagram}
          />
        )}
    </>
  );
  return (
    <>
      <div ref={topRef} className={`${styles.home} ${styles.homeFull} ${styles.flowPage} ${styles.stFlow}`}>
        <div className={styles.projHead}>
          <button type="button" className={styles.backBtn} onClick={onBack} aria-label="Back to drafts" title="Back to drafts">
            <Icon name="back" size={18} />
          </button>
          <StepBar step={step} isDone={stepDone} canGoTo={canGoTo} onGo={goTo} />
          {titleSlot && createPortal(<h1 className={styles.topTitleText}>{post.name}</h1>, titleSlot)}
          {post.posted ? (
            <span className={`${styles.pill} ${styles.pillOk}`}>
              <Icon name="check" size={11} /> {postedLabel(post.postedAt)}
            </span>
          ) : post.scheduledFor ? (
            <span className={`${styles.pill} ${styles.pillWarn}`}>
              <Icon name="clock" size={11} /> {scheduledLabel(post.scheduledFor)}
            </span>
          ) : null}
          {post.posted && (
            <button className={styles.btnGhost2} onClick={() => onSetPosted(false)}>
              Move back to drafts
            </button>
          )}
        </div>
        {!canPost && !post.posted && (
          <button type="button" className={styles.linkIgHint} onClick={onOpenInstagram}>
            <Icon name="instagram" size={12} /> Link an Instagram account to post
          </button>
        )}


        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files) onAddMedia(e.target.files, post.folderId);
            e.target.value = "";
          }}
        />
        <div className={styles.stStage}>
          {leaving && (
            <section key={`out-${leaving.step}`} className={`${styles.stSlot} ${leaving.dir > 0 ? styles.stOutLeft : styles.stOutRight}`} aria-hidden="true" inert>
              <div className={styles.stCard}>
                <div className={styles.stBody}>{renderStep(leaving.step)}</div>
              </div>
            </section>
          )}
          <section key={`in-${step}`} className={`${styles.stSlot} ${leaving ? (enterDir > 0 ? styles.stInLeft : styles.stInRight) : ""}`}>
            <div className={styles.stCard}>
              <div className={styles.stBody}>{renderStep(step)}</div>
            </div>
          </section>
        </div>

        <div className={styles.flowFooter}>
          {step > 0 ? (
            <button type="button" className={styles.flowBack} onClick={() => goTo((step - 1) as PostStep)}>
              <Icon name="l" size={18} /> Back
            </button>
          ) : (
            <span />
          )}
          <div className={styles.flowFooterRight}>
            {step === 3 && isAdmin && !post.posted && shareBlocked && <span className={styles.footerHint}>{shareBlocked}</span>}
            {step < 3 ? (
              canGoTo((step + 1) as PostStep) && (
                <button type="button" className={styles.flowNext} onClick={() => goTo((step + 1) as PostStep)}>
                  Next <Icon name="r" size={18} />
                </button>
              )
            ) : post.posted ? (
              <span className={`${styles.pill} ${styles.pillOk}`}>
                <Icon name="check" size={11} /> Shared to Instagram
              </span>
            ) : !isAdmin ? (
              <span className={`${styles.pill} ${styles.pillWarn}`}>
                <Icon name="clock" size={11} /> {post.scheduledFor ? "Scheduled by an admin" : "With an admin for review"}
              </span>
            ) : (
              !shareBlocked && (
                <button type="button" className={styles.flowNext} onClick={() => setConfirmOpen(true)}>
                  <Icon name="send" size={18} /> {mode === "later" ? "Schedule" : "Share"}
                </button>
              )
            )}
          </div>
        </div>
      </div>

      {publishing && (
        <PublishModal
          handle={handle}
          count={slides.length}
          onDone={() => {
            setPublishing(false);
            onSetPosted(true);
            onBack();
          }}
        />
      )}

      {confirmOpen && (
        <div className={styles.overlay} onClick={() => setConfirmOpen(false)}>
          <div className={styles.modal} role="alertdialog" aria-modal="true" aria-labelledby="confirmTitle" onClick={(e) => e.stopPropagation()}>
            <h2 id="confirmTitle">{mode === "later" ? `Schedule for ${handle}?` : `Post to ${handle}?`}</h2>
            <p className={styles.confirmText}>
              {mode === "later"
                ? `${post.name} (${slides.length} ${slides.length === 1 ? "photo" : "photos"}) will go live on Instagram ${new Date(scheduleAt).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}.`
                : `This shares ${post.name} (${slides.length} ${slides.length === 1 ? "photo" : "photos"}) on Instagram right away. Everyone following the account will see it.`}
            </p>
            <div className={`${styles.modalActions} ${styles.confirmActions}`}>
              <button type="button" className={styles.btnGhost} autoFocus onClick={() => setConfirmOpen(false)}>
                Cancel
              </button>
              <button type="button" className={styles.btnPrimary} onClick={share}>
                {mode === "later" ? "Yes, schedule it" : "Yes, post it"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

type PostStep = 0 | 1 | 2 | 3;

// What teammates see on step 3. Only admins do the final review and post.
function AdminReviewNotice({ group, post, slides, handle }: { group: Group; post: PostCard; slides: Photo[]; handle: string }) {
  const admins = group.members.filter((m) => m.role === "admin");
  const names = admins.map((m) => m.name.split(/\s+/)[0]);
  const who = names.length === 0 ? "An admin" : names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`;
  const cover = slides[0] ?? null;

  let icon: keyof typeof ICON_PATHS = "eye";
  let title = "This post is being reviewed by an admin";
  let body = `${who} will look everything over one more time and post it to ${handle}. You can still make changes in Photos and Details until then.`;
  if (post.posted) {
    icon = "check";
    title = "This post is live";
    body = `An admin shared it to ${handle}${post.postedAt ? ` on ${new Date(post.postedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}` : ""}.`;
  } else if (post.scheduledFor) {
    icon = "clock";
    title = "An admin scheduled this post";
    body = `It goes live on ${handle} on ${new Date(post.scheduledFor).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}. You can still make changes in Photos and Details until then.`;
  }

  return (
    <div className={styles.reviewNotice}>
      <div className={styles.reviewNoticeCard}>
        <span className={styles.reviewNoticeCover}>
          <PhotoThumb photo={cover} />
          <span className={`${styles.reviewNoticeBadge} ${post.posted ? styles.reviewNoticeBadgeOk : ""}`}>
            <Icon name={icon} size={16} />
          </span>
        </span>
        <h2>{title}</h2>
        <p>{body}</p>
        {admins.length > 0 && (
          <div className={styles.reviewNoticeAdmins}>
            <span className={styles.hint}>{admins.length === 1 ? "Admin" : "Admins"}</span>
            {admins.map((m) => (
              <span key={m.id} className={styles.reviewNoticeAdmin}>
                <Avatar name={m.name} color={m.color} fg={m.fg} size="sm" />
                {m.name}
              </span>
            ))}
          </div>
        )}
        <p className={styles.reviewNoticeMeta}>
          {slides.length} {slides.length === 1 ? "photo" : "photos"} · {post.draft.caption.trim() ? "caption added" : "no caption yet"}
        </p>
      </div>
    </div>
  );
}

const POST_STEPS: { label: string; sub: string }[] = [
  { label: "Photos", sub: "Upload and vote" },
  { label: "Edit", sub: "Crop, filters, adjust" },
  { label: "Details", sub: "Caption, music, tags" },
  { label: "Review", sub: "Check and share" },
];

function StepBar({
  step,
  isDone,
  canGoTo,
  onGo,
}: {
  step: PostStep;
  isDone: (i: PostStep) => boolean;
  canGoTo: (i: PostStep) => boolean;
  onGo: (i: PostStep) => void;
}) {
  return (
    <ol className={styles.stepBar} aria-label="Post steps">
      {POST_STEPS.map((s, idx) => {
        const i = idx as PostStep;
        const done = isDone(i);
        const on = step === i;
        return (
          <li key={s.label} className={styles.stepCell}>
            <button
              type="button"
              className={`${styles.stepItem} ${on ? styles.stepItemOn : ""} ${done && !on ? styles.stepItemDone : ""}`}
              disabled={!canGoTo(i)}
              aria-current={on ? "step" : undefined}
              onClick={() => onGo(i)}
            >
              <span className={styles.stepNum}>{done && !on ? <Icon name="check" size={14} /> : idx + 1}</span>
              <span className={styles.stepText}>
                <b>{s.label}</b>
              </span>
            </button>
            {idx < POST_STEPS.length - 1 && <span className={`${styles.stepLine} ${done ? styles.stepLineDone : ""}`} />}
          </li>
        );
      })}
    </ol>
  );
}

/* ---------- music: real song search (Apple's public iTunes Search API, 30s previews) ---------- */
type Song = { id: number; title: string; artist: string; art?: string; preview: string };

async function searchSongs(term: string, signal?: AbortSignal): Promise<Song[]> {
  const url = `https://itunes.apple.com/search?media=music&entity=song&limit=8&term=${encodeURIComponent(term)}`;
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`Search failed (${res.status})`);
  const json = (await res.json()) as { results?: { trackId: number; trackName: string; artistName: string; artworkUrl100?: string; previewUrl?: string }[] };
  return (json.results ?? [])
    .filter((r) => r.previewUrl)
    .map((r) => ({ id: r.trackId, title: r.trackName, artist: r.artistName, art: r.artworkUrl100, preview: r.previewUrl! }));
}

/** One audio element for the whole app, so only one song plays at a time. */
const songPlayer = (() => {
  let el: HTMLAudioElement | null = null;
  let current: string | null = null;
  const subs = new Set<() => void>();
  const emit = () => subs.forEach((f) => f());
  const audio = () => {
    if (!el) {
      el = new Audio();
      el.addEventListener("ended", () => {
        current = null;
        emit();
      });
    }
    return el;
  };
  const stop = () => {
    el?.pause();
    current = null;
    emit();
  };
  const play = (url: string) => {
    const a = audio();
    if (a.src !== url) a.src = url;
    a.currentTime = 0;
    current = url;
    emit();
    a.play().catch(() => {
      if (current === url) stop();
    });
  };
  return {
    current: () => current,
    play,
    stop,
    toggle: (url: string) => (current === url ? stop() : play(url)),
    subscribe: (f: () => void) => {
      subs.add(f);
      return () => {
        subs.delete(f);
      };
    },
  };
})();

function useNowPlaying() {
  const [now, setNow] = useState<string | null>(null);
  useEffect(() => songPlayer.subscribe(() => setNow(songPlayer.current())), []);
  return now;
}

function MusicPicker({ d, set }: { d: Draft; set: (patch: Partial<Draft>) => void }) {
  const [query, setQuery] = useState("");
  const [songs, setSongs] = useState<Song[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  const playing = useNowPlaying();

  useEffect(() => {
    if (d.audio) return;
    const ctrl = new AbortController();
    const t = window.setTimeout(() => {
      setStatus("loading");
      searchSongs(query.trim() || "feel good pop", ctrl.signal)
        .then((list) => {
          setSongs(list);
          setStatus("idle");
        })
        .catch((e) => {
          if ((e as Error).name !== "AbortError") setStatus("error");
        });
    }, query.trim() ? 300 : 0);
    return () => {
      ctrl.abort();
      window.clearTimeout(t);
    };
  }, [query, d.audio]);

  // songs picked before search was real only have a name: find their preview once
  useEffect(() => {
    if (!d.audio || d.audioPreview) return;
    const ctrl = new AbortController();
    searchSongs(d.audio.replace(" · ", " "), ctrl.signal)
      .then(([hit]) => {
        if (hit) set({ audioPreview: hit.preview, audioArt: hit.art });
      })
      .catch(() => {});
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.audio, d.audioPreview]);

  const pick = (song: Song) => {
    set({ audio: `${song.title} · ${song.artist}`, audioPreview: song.preview, audioArt: song.art });
    songPlayer.play(song.preview);
  };
  const remove = () => {
    if (d.audioPreview && songPlayer.current() === d.audioPreview) songPlayer.stop();
    set({ audio: undefined, audioPreview: undefined, audioArt: undefined });
  };

  if (d.audio)
    return (
      <div className={styles.field}>
        <div className={styles.song}>
          {d.audioArt ? <img className={styles.songArt} src={d.audioArt} alt="" /> : <span className={styles.songArt}><Icon name="music" size={16} /></span>}
          <span className={styles.songText}>
            <b>{d.audio.split(" · ")[0]}</b>
            <small>{d.audio.split(" · ").slice(1).join(" · ")}</small>
          </span>
          {d.audioPreview && (
            <button type="button" className={styles.songPlay} onClick={() => songPlayer.toggle(d.audioPreview!)} aria-label={playing === d.audioPreview ? "Pause" : "Play"} title={playing === d.audioPreview ? "Pause" : "Play preview"}>
              <Icon name={playing === d.audioPreview ? "pause" : "play"} size={16} />
            </button>
          )}
          <button type="button" className={styles.iconClose} onClick={remove} title="Remove song">
            <Icon name="x" size={13} />
          </button>
        </div>
      </div>
    );

  return (
    <div className={styles.field}>
      <label htmlFor="daudio" className={styles.srOnly}>
        Search music
      </label>
      <input id="daudio" className={styles.input} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search songs or artists" autoComplete="off" />
      <div className={styles.songList} aria-busy={status === "loading"}>
        {songs.map((song) => (
          <div key={song.id} className={styles.song}>
            {song.art ? <img className={styles.songArt} src={song.art} alt="" /> : <span className={styles.songArt} />}
            <button type="button" className={styles.songText} onClick={() => pick(song)} title="Add this song">
              <b>{song.title}</b>
              <small>{song.artist}</small>
            </button>
            <button type="button" className={styles.songPlay} onClick={() => songPlayer.toggle(song.preview)} aria-label={playing === song.preview ? "Pause preview" : "Play preview"} title={playing === song.preview ? "Pause" : "Play preview"}>
              <Icon name={playing === song.preview ? "pause" : "play"} size={16} />
            </button>
            <button type="button" className={styles.songAdd} onClick={() => pick(song)}>
              Add
            </button>
          </div>
        ))}
        {status === "loading" && songs.length === 0 && <span className={styles.hint}>Searching…</span>}
        {status === "error" && <span className={styles.hint}>Couldn’t reach the music search. Check your connection and try again.</span>}
        {status === "idle" && songs.length === 0 && <span className={styles.hint}>No songs match “{query}”.</span>}
      </div>
      <span className={styles.hint}>30-second previews from Apple Music.</span>
    </div>
  );
}

type DraftFieldName = "caption" | "audio" | "people" | "collab" | "products" | "location" | "account" | "audience" | "shareOn" | "more" | "alt";

// One editable piece of the post draft. Used by the Details step and by the
// quick-edit dropdowns on the Review step, so both always stay in sync.
function DraftField({
  field,
  group,
  post,
  onUpdateDraft,
  onOpenInstagram,
  slides = [],
  tagText,
  onTagText,
  focusTag = 0,
}: {
  slides?: Photo[];
  field: DraftFieldName;
  group: Group;
  post: PostCard;
  onUpdateDraft: (fn: (draft: Draft) => Draft) => void;
  onOpenInstagram: () => void;
  /** the "tag someone" box can be owned by the caller, so a tag on the photo can mirror it */
  tagText?: string;
  onTagText?: (v: string) => void;
  /** bump to focus the "tag someone" box (after a click on the photo) */
  focusTag?: number;
}) {
  const [localPerson, setLocalPerson] = useState("");
  const personInput = tagText ?? localPerson;
  const setPersonInput = onTagText ?? setLocalPerson;
  const personRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focusTag) personRef.current?.focus();
  }, [focusTag]);
  const [productInput, setProductInput] = useState("");
  const d = post.draft;
  const set = (patch: Partial<Draft>) => onUpdateDraft((draft) => ({ ...draft, ...patch }));

  const tagged = d.taggedPeople ?? [];
  const products = d.taggedProducts ?? [];
  const accounts = group.instagramAccounts;
  const account = accounts.find((a) => a.id === d.instagramAccountId) ?? accounts[0];
  const locationIdeas = [group.name, "Lawrence, Kansas", "University of Kansas", "Massachusetts Street"].filter((l) => l !== d.location);

  const addPerson = (raw: string) => {
    const h = normalizeHandle(raw);
    if (!h || tagged.includes(h)) return;
    set({ taggedPeople: [...tagged, h] });
  };
  const removePerson = (h: string) => set({ taggedPeople: tagged.filter((x) => x !== h) });
  const addProduct = (raw: string) => {
    const p = raw.trim();
    if (!p || products.includes(p)) return;
    set({ taggedProducts: [...products, p] });
  };
  const teamHandles = new Set(group.members.map((m) => normalizeHandle(m.username || m.name)));
  const otherTagged = tagged.filter((h) => !teamHandles.has(h));

  if (field === "caption")
    return (
      <div className={styles.field}>
        <label htmlFor="dcaption" className={styles.srOnly}>
          Caption
        </label>
        <textarea
          id="dcaption"
          className={`${styles.captionBox} ${styles.captionTall}`}
          value={d.caption}
          onChange={(e) => set({ caption: e.target.value })}
          placeholder="Add a caption…"
          maxLength={2200}
        />
        <span className={styles.fieldCount}>{d.caption.length.toLocaleString()}/2,200</span>
      </div>
    );
  if (field === "audio") return <MusicPicker d={d} set={set} />;
  if (field === "people")
    return (
      <div className={styles.field}>
        <label>
          <Icon name="user" size={13} /> Tag people
        </label>
        <div className={styles.chipRow}>
          {group.members.map((m) => {
            const h = normalizeHandle(m.username || m.name);
            const on = tagged.includes(h);
            return (
              <button key={m.id} type="button" className={`${styles.pchip} ${on ? styles.pchipOn : ""}`} aria-pressed={on} onClick={() => (on ? removePerson(h) : addPerson(h))}>
                {on && <Icon name="check" size={12} />} {m.name}
              </button>
            );
          })}
          {otherTagged.map((h) => (
            <button key={h} type="button" className={`${styles.pchip} ${styles.pchipOn}`} onClick={() => removePerson(h)} title="Remove tag">
              {h} <Icon name="x" size={11} />
            </button>
          ))}
        </div>
        <form
          className={styles.inlineAdd}
          onSubmit={(e) => {
            e.preventDefault();
            addPerson(personInput);
            setPersonInput("");
          }}
        >
          <input ref={personRef} className={styles.input} value={personInput} onChange={(e) => setPersonInput(e.target.value)} placeholder="Tag someone else, e.g. @username" aria-label="Tag someone else" />
          <button type="submit" className={styles.btnGhost2} disabled={!personInput.trim()}>
            Tag
          </button>
        </form>
      </div>
    );
  if (field === "collab") {
    const collabs = d.collaborators ?? [];
    const toggle = (h: string) => set({ collaborators: collabs.includes(h) ? collabs.filter((x) => x !== h) : [...collabs, h] });
    return (
      <div className={styles.field}>
        <label>
          <Icon name="user" size={13} /> Invite collaborators
        </label>
        <span className={styles.fieldHelp}>Collaborators&rsquo; names show on the post and it appears on their profile too.</span>
        <div className={styles.chipRow}>
          {[...new Set([...collabs, "@" + (group.name.toLowerCase().replace(/[^a-z0-9]+/g, "") || "brand") + ".studio"])].map((h) => {
            const on = collabs.includes(h);
            return (
              <button key={h} type="button" className={`${styles.pchip} ${on ? styles.pchipOn : ""}`} aria-pressed={on} onClick={() => toggle(h)}>
                {on && <Icon name="check" size={12} />} {h}
              </button>
            );
          })}
        </div>
        <form
          className={styles.inlineAdd}
          onSubmit={(e) => {
            e.preventDefault();
            const h = normalizeHandle(personInput);
            if (h && !collabs.includes(h)) set({ collaborators: [...collabs, h] });
            setPersonInput("");
          }}
        >
          <input className={styles.input} value={personInput} onChange={(e) => setPersonInput(e.target.value)} placeholder="@account" aria-label="Collaborator account" />
          <button type="submit" className={styles.btnGhost2} disabled={!personInput.trim()}>
            Invite
          </button>
        </form>
      </div>
    );
  }
  if (field === "alt")
    return (
      <div className={styles.field}>
        <label>
          <Icon name="eye" size={13} /> Alt text
        </label>
        <span className={styles.fieldHelp}>Describes each photo for people who use screen readers.</span>
        <div className={styles.altList}>
          {slides.map((p, i) => (
            <label key={p.id} className={styles.altRow}>
              <span className={styles.altThumb}>
                <EditedPhoto photo={p} edit={d.edits?.[p.id]} ratio="1:1" />
              </span>
              <input
                className={styles.input}
                value={d.edits?.[p.id]?.alt ?? ""}
                placeholder={`Describe photo ${i + 1}`}
                onChange={(e) => {
                  const v = e.target.value;
                  onUpdateDraft((draft) => ({ ...draft, edits: { ...(draft.edits ?? {}), [p.id]: { ...(draft.edits?.[p.id] ?? {}), alt: v } } }));
                }}
              />
            </label>
          ))}
        </div>
      </div>
    );
  if (field === "products")
    return (
      <div className={styles.field}>
        <label>
          <Icon name="bag" size={13} /> Tag products <span className={styles.fieldNote}>(optional)</span>
        </label>
        <form
          className={styles.inlineAdd}
          onSubmit={(e) => {
            e.preventDefault();
            addProduct(productInput);
            setProductInput("");
          }}
        >
          <input className={styles.input} value={productInput} onChange={(e) => setProductInput(e.target.value)} placeholder="Product name" aria-label="Product name" />
          <button type="submit" className={styles.btnGhost2} disabled={!productInput.trim()}>
            Add
          </button>
        </form>
        {products.length > 0 && (
          <div className={styles.chipRow}>
            {products.map((p) => (
              <button key={p} type="button" className={`${styles.pchip} ${styles.pchipOn}`} onClick={() => set({ taggedProducts: products.filter((x) => x !== p) })} title="Remove">
                {p} <Icon name="x" size={11} />
              </button>
            ))}
          </div>
        )}
      </div>
    );
  if (field === "location")
    return (
      <div className={styles.field}>
        <label htmlFor="dlocation">
          <Icon name="pin" size={13} /> Location <span className={styles.fieldNote}>(optional)</span>
        </label>
        <input id="dlocation" className={styles.input} value={d.location ?? ""} onChange={(e) => set({ location: e.target.value })} placeholder="Add location" />
        {!d.location && (
          <div className={styles.chipRow}>
            {locationIdeas.slice(0, 3).map((l) => (
              <button key={l} type="button" className={styles.pchip} onClick={() => set({ location: l })}>
                {l}
              </button>
            ))}
          </div>
        )}
        <span className={styles.fieldHelp}>Anyone who sees the post can see this location.</span>
      </div>
    );
  if (field === "account")
    return (
      <div className={styles.field}>
        <label htmlFor="daccount">
          <Icon name="instagram" size={13} /> Post to
        </label>
        {accounts.length === 0 ? (
          <button type="button" className={styles.linkIgHint} onClick={onOpenInstagram}>
            <Icon name="instagram" size={12} /> Link an Instagram account to post
          </button>
        ) : (
          <select id="daccount" className={styles.input} value={account?.id ?? ""} onChange={(e) => set({ instagramAccountId: e.target.value })}>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.handle}
              </option>
            ))}
          </select>
        )}
      </div>
    );
  if (field === "audience")
    return (
      <div className={styles.field}>
        <label>
          <Icon name="eye" size={13} /> Audience
        </label>
        <div className={`${styles.roleToggle} ${styles.toggleFull}`}>
          <button type="button" className={`${styles.roleBtn} ${d.audience !== "close" ? styles.roleBtnOn : ""}`} onClick={() => set({ audience: "everyone" })}>
            Everyone
          </button>
          <button type="button" className={`${styles.roleBtn} ${d.audience === "close" ? styles.roleBtnOn : ""}`} onClick={() => set({ audience: "close" })}>
            Close friends
          </button>
        </div>
      </div>
    );
  if (field === "shareOn")
    return (
      <div className={styles.field}>
        <label>
          <Icon name="share" size={13} /> Also share on
        </label>
        <label className={styles.switchRow}>
          <span>Facebook</span>
          <input type="checkbox" className={styles.switch} checked={!!d.shareFacebook} onChange={(e) => set({ shareFacebook: e.target.checked })} />
        </label>
        <label className={styles.switchRow}>
          <span>Threads</span>
          <input type="checkbox" className={styles.switch} checked={!!d.shareThreads} onChange={(e) => set({ shareThreads: e.target.checked })} />
        </label>
      </div>
    );
  if (field === "more")
    return (
      <div className={styles.field}>
        <label>
          <Icon name="sliders" size={13} /> More options
        </label>
        <label className={styles.switchRow}>
          <span>Hide like count</span>
          <input type="checkbox" className={styles.switch} checked={!!d.hideLikeCount} onChange={(e) => set({ hideLikeCount: e.target.checked })} />
        </label>
        <label className={styles.switchRow}>
          <span>Turn off commenting</span>
          <input type="checkbox" className={styles.switch} checked={!!d.commentsOff} onChange={(e) => set({ commentsOff: e.target.checked })} />
        </label>
      </div>
    );
  return null;
}

function DetailsStep({
  group,
  post,
  slides,
  onUpdateDraft,
  onOpenInstagram,
}: {
  group: Group;
  post: PostCard;
  slides: Photo[];
  onUpdateDraft: (fn: (draft: Draft) => Draft) => void;
  onOpenInstagram: () => void;
}) {
  const d = post.draft;
  const [open, setOpen] = useState<DraftFieldName | null>(null);
  // a spot clicked on the photo, waiting for someone to be tagged there
  const [pendingTag, setPendingTag] = useState<TagSpot | null>(null);
  // what's being typed in the "tag someone" box; the waiting tag on the photo shows it live
  const [tagText, setTagText] = useState("");
  const [focusTag, setFocusTag] = useState(0);
  // Tagging from the panel: the first person added while a spot is waiting is pinned to it;
  // untagging someone removes their spot.
  const updateDraft = (fn: (draft: Draft) => Draft) => {
    const before = d.taggedPeople ?? [];
    const added = (fn(d).taggedPeople ?? []).filter((h) => !before.includes(h));
    const spot = pendingTag;
    onUpdateDraft((draft) => {
      const next = fn(draft);
      const people = next.taggedPeople ?? [];
      const spots = Object.fromEntries(Object.entries(next.tagSpots ?? {}).filter(([h]) => people.includes(h)));
      if (spot && added[0]) spots[added[0]] = spot;
      return { ...next, tagSpots: spots };
    });
    if (spot && added.length) setPendingTag(null);
  };
  const untag = (h: string) => updateDraft((draft) => ({ ...draft, taggedPeople: (draft.taggedPeople ?? []).filter((x) => x !== h) }));
  const fieldProps = { group, post, onUpdateDraft: updateDraft, onOpenInstagram, slides };
  const peopleProps = { ...fieldProps, tagText, onTagText: setTagText, focusTag };
  const tagCard = (key: string, spot: TagSpot, label: string, onRemove: () => void, pending = false) => (
    <span
      key={key}
      className={`${styles.photoTag} ${spot.y > 0.82 ? styles.photoTagUp : ""} ${pending ? styles.photoTagPending : ""}`}
      style={{ left: `${spot.x * 100}%`, top: `${spot.y * 100}%` }}
      onClick={(e) => e.stopPropagation()}
    >
      <span className={styles.photoTagText}>{label}</span>
      <button type="button" className={styles.photoTagX} onClick={onRemove} aria-label={pending ? "Cancel tag" : `Remove tag ${label}`}>
        <Icon name="x" size={12} />
      </button>
    </span>
  );
  const tagOverlay = (photoId: string) => (
    <>
      {Object.entries(d.tagSpots ?? {})
        .filter(([h, spot]) => spot.photoId === photoId && (d.taggedPeople ?? []).includes(h))
        .map(([h, spot]) => tagCard(h, spot, h, () => untag(h)))}
      {pendingTag?.photoId === photoId &&
        tagCard("pending", pendingTag, tagText.trim() ? normalizeHandle(tagText) : "", () => {
          setPendingTag(null);
          setTagText("");
        }, true)}
    </>
  );
  const accounts = group.instagramAccounts;
  const account = accounts.find((a) => a.id === d.instagramAccountId) ?? accounts[0];
  const altCount = slides.filter((p) => d.edits?.[p.id]?.alt?.trim()).length;
  const shareOn = [d.shareFacebook && "Facebook", d.shareThreads && "Threads"].filter(Boolean).join(", ");
  const extras = [d.hideLikeCount && "Like count hidden", d.commentsOff && "Comments off"].filter(Boolean).join(" · ");

  // Same order as Instagram's "Create new post" panel; InSync extras (music, products,
  // account, audience) follow before the collapsible sections.
  const rows: { field: DraftFieldName; icon: keyof typeof ICON_PATHS; label: string; value?: string; section?: boolean }[] = [
    { field: "location", icon: "pin", label: "Add location", value: d.location },
    { field: "collab", icon: "user", label: "Add collaborators", value: (d.collaborators ?? []).join(", ") },
    { field: "people", icon: "user", label: "Tag people", value: (d.taggedPeople ?? []).join(", ") },
    { field: "audio", icon: "music", label: "Add music", value: d.audio },
    { field: "products", icon: "bag", label: "Tag products", value: (d.taggedProducts ?? []).join(", ") },
    { field: "account", icon: "instagram", label: "Post to", value: account?.handle },
    { field: "audience", icon: "eye", label: "Audience", value: d.audience === "close" ? "Close friends" : "Everyone" },
    { field: "shareOn", icon: "chev", label: "Share to", value: shareOn || undefined, section: true },
    { field: "alt", icon: "chev", label: "Accessibility", value: altCount ? `${altCount}/${slides.length} alt text` : undefined, section: true },
    { field: "more", icon: "chev", label: "Advanced settings", value: extras || undefined, section: true },
  ];
  const row = (r: (typeof rows)[number]) => {
    const isOpen = open === r.field;
    return (
      <div key={r.field} className={`${styles.dRow} ${isOpen ? styles.dRowOpen : ""} ${r.section ? styles.dSection : ""}`}>
        <button type="button" className={styles.dRowHead} onClick={() => setOpen(isOpen ? null : r.field)} aria-expanded={isOpen}>
          <span>{r.label}</span>
          {r.value && <small>{r.value}</small>}
          <i className={`${styles.dChev} ${r.section && isOpen ? styles.dChevUp : ""}`}>
            <Icon name={r.icon} size={18} />
          </i>
        </button>
        {isOpen && (
          <div className={styles.dRowBody}>
            <DraftField field={r.field} {...(r.field === "people" ? peopleProps : fieldProps)} />
          </div>
        )}
      </div>
    );
  };

  return (
    <div className={styles.igDetails}>
      <div className={styles.tagWrap}>
        <button type="button" className={styles.tagPill} onClick={() => setOpen("people")}>
          Click photo to tag people
        </button>
        <PhotoStrip
          slides={slides}
          ratioMode={d.ratio ?? "4:5"}
          edits={d.edits ?? {}}
          onPhotoClick={(photoId, x, y) => {
            setPendingTag({ photoId, x, y });
            setOpen("people");
            setFocusTag((n) => n + 1);
          }}
          overlay={tagOverlay}
        />
      </div>
      <section className={styles.igPanel} aria-label="Post details">
        <div className={styles.igWho}>
          <span className={styles.groupBarIcon} style={{ "--c": group.color, "--cf": inkOn(group.color) } as CSSProperties}>
            {initials(group.name)}
          </span>
          <b>{(account?.handle ?? primaryHandle(group)).replace(/^@/, "")}</b>
        </div>
        <DraftField field="caption" {...fieldProps} />
        <div className={styles.dRows}>
          {rows.filter((r) => !r.section).map(row)}
          <label className={styles.dToggle}>
            <span>
              Add AI label
              <small>Required for realistic photos made with AI. People will see it on the post.</small>
            </span>
            <input type="checkbox" className={styles.switch} checked={!!d.aiLabel} onChange={(e) => onUpdateDraft((x) => ({ ...x, aiLabel: e.target.checked }))} />
          </label>
          {rows.filter((r) => r.section).map(row)}
        </div>
      </section>
    </div>
  );
}

function ReviewStep({
  group,
  post,
  slides,
  handle,
  credits,
  inCount,
  threshold,
  mode,
  setMode,
  scheduleAt,
  setScheduleAt,
  onEdit,
  onUpdateDraft,
  onOpenInstagram,
}: {
  group: Group;
  post: PostCard;
  slides: Photo[];
  handle: string;
  credits: string[];
  inCount: number;
  threshold: number;
  mode: "now" | "later";
  setMode: (m: "now" | "later") => void;
  scheduleAt: string;
  setScheduleAt: (v: string) => void;
  onEdit: (step: PostStep) => void;
  onUpdateDraft: (fn: (draft: Draft) => Draft) => void;
  onOpenInstagram: () => void;
}) {
  const d = post.draft;
  const [editing, setEditing] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!editing) return;
    const onDown = (e: MouseEvent) => {
      const open = listRef.current?.querySelector("[data-open='true']");
      if (open && !open.contains(e.target as Node)) setEditing(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setEditing(null);
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [editing]);

  const fieldProps = { group, post, onUpdateDraft, onOpenInstagram };
  const tagged = d.taggedPeople ?? [];
  const products = d.taggedProducts ?? [];
  const shareOn = [d.shareFacebook && "Facebook", d.shareThreads && "Threads"].filter(Boolean).join(", ");
  const extras = [d.hideLikeCount && "Like count hidden", d.commentsOff && "Comments off", d.aiLabel && "AI label"].filter(Boolean).join(" · ");

  const renderItem = (label: string, value: string | undefined, empty: string, editor: ReactNode) => {
    const open = editing === label;
    return (
      <div key={label} className={`${styles.sumRow} ${open ? styles.sumRowOpen : ""}`} data-open={open}>
        <span className={styles.sumLabel}>{label}</span>
        <span className={value ? styles.sumValue : `${styles.sumValue} ${styles.sumEmpty}`}>{value || empty}</span>
        {!post.posted && (
          <button type="button" className={styles.linkBtn} onClick={() => setEditing(open ? null : label)} aria-expanded={open}>
            {open ? "Done" : "Edit"} <Icon name="chev" size={12} />
          </button>
        )}
        {open && (
          <div className={styles.quickEdit} role="dialog" aria-label={`Edit ${label.toLowerCase()}`}>
            {editor}
            <div className={styles.quickEditFoot}>
              <button type="button" className={styles.btnSm} onClick={() => setEditing(null)}>
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };
  const removeSlide = (id: string) => onUpdateDraft((draft) => ({ ...draft, slideIds: draft.slideIds.filter((x) => x !== id) }));

  return (
    <div className={styles.reviewLayout}>
      <div className={styles.reviewPhone}>
        <InstagramPreviewCard group={group} post={post} slides={slides} handle={handle} />
      </div>
      <div className={styles.reviewSummary}>
        <h3>Everything look right?</h3>
        <p className={styles.hint}>This is exactly what will go out. Fix anything here before you share.</p>
        <div ref={listRef} className={styles.sumList}>
          {renderItem(
            "Photos",
            `${slides.length} ${slides.length === 1 ? "photo" : "photos"} · ${inCount} with ${threshold}+ thumbs up`,
            "No photos yet",
            <div className={styles.field}>
              <label>In the carousel</label>
              <div className={styles.quickThumbs}>
                {slides.map((p, i) => (
                  <span key={p.id} className={styles.quickThumb}>
                    <PhotoThumb photo={p} />
                    <button type="button" onClick={() => removeSlide(p.id)} title="Remove from carousel" aria-label={`Remove photo ${i + 1} from carousel`}>
                      <Icon name="x" size={11} />
                    </button>
                  </span>
                ))}
              </div>
              <button type="button" className={styles.linkBtn} onClick={() => onEdit(0)}>
                Add or vote on photos
              </button>
            </div>
          )}
          {renderItem("Caption", d.caption.trim() ? d.caption : undefined, "No caption", <DraftField field="caption" {...fieldProps} />)}
          {renderItem("Audio", d.audio, "No audio", <DraftField field="audio" {...fieldProps} />)}
          {renderItem("Tagged", tagged.join(", "), "No one tagged", <DraftField field="people" {...fieldProps} />)}
          {renderItem("Products", products.join(", "), "None", <DraftField field="products" {...fieldProps} />)}
          {renderItem("Location", d.location, "No location", <DraftField field="location" {...fieldProps} />)}
          {renderItem("Post to", handle, "Not linked", <DraftField field="account" {...fieldProps} />)}
          {renderItem("Audience", d.audience === "close" ? "Close friends" : "Everyone", "", <DraftField field="audience" {...fieldProps} />)}
          {renderItem("Also share on", shareOn, "Off", <DraftField field="shareOn" {...fieldProps} />)}
          {renderItem("Settings", extras, "Defaults", <DraftField field="more" {...fieldProps} />)}
          <div className={styles.sumRow}>
            <span className={styles.sumLabel}>Credits</span>
            <span className={styles.sumValue}>{credits.length ? credits.map((c) => `Shot by ${c}`).join(" · ") : "—"}</span>
          </div>
        </div>

        {!post.posted && (
          <div className={styles.field}>
            <label>When</label>
            <div className={styles.roleToggle}>
              <button type="button" className={`${styles.roleBtn} ${mode === "now" ? styles.roleBtnOn : ""}`} onClick={() => setMode("now")}>
                Post now
              </button>
              <button type="button" className={`${styles.roleBtn} ${mode === "later" ? styles.roleBtnOn : ""}`} onClick={() => setMode("later")}>
                Schedule
              </button>
            </div>
            {mode === "later" && <input type="datetime-local" className={styles.input} value={scheduleAt} onChange={(e) => setScheduleAt(e.target.value)} />}
          </div>
        )}
      </div>
    </div>
  );
}

function InstagramPreviewCard({ group, post, slides, handle: handleIn }: { group: Group; post: PostCard; slides: Photo[]; handle?: string }) {
  const [pvIndex, setPvIndex] = useState(0);
  const activeIndex = Math.min(pvIndex, Math.max(0, slides.length - 1));
  const handle = (handleIn ?? primaryHandle(group)).replace(/^@/, "");
  const d = post.draft;
  const sub = [d.location, !d.audioPreview && d.audio && `♪ ${d.audio}`].filter(Boolean) as string[];
  const playing = useNowPlaying();

  return (
    <div className={styles.pvCard}>
      <div className={styles.pvHead}>
        <span className={styles.groupIcon} style={{ "--c": group.color, "--cf": inkOn(group.color), width: "30px", height: "30px", borderRadius: "50%", fontSize: "11px" } as CSSProperties}>
          {initials(group.name)}
        </span>
        <span className={styles.pvWho}>
          <b>{handle}</b>
          {sub.map((s) => (
            <small key={s}>{s}</small>
          ))}
          {d.audio && d.audioPreview && (
            <button type="button" className={styles.pvSong} onClick={() => songPlayer.toggle(d.audioPreview!)} title={playing === d.audioPreview ? "Pause" : "Play song"}>
              <Icon name={playing === d.audioPreview ? "pause" : "play"} size={10} />
              <span>{d.audio}</span>
            </button>
          )}
        </span>
      </div>
      <div className={styles.pvImage}>
        {slides.length === 0 ? (
          <PhotoThumb photo={null} />
        ) : (
          <>
            <EditedPhoto
              photo={slides[activeIndex]}
              edit={d.edits?.[slides[activeIndex].id]}
              ratio={resolveRatio(d.ratio === "mix" ? "mix" : (d.ratio ?? "4:5"), d.edits?.[slides[activeIndex].id])}
            />
            {(d.taggedPeople?.length ?? 0) > 0 && (
              <span className={styles.pvTag} title={d.taggedPeople!.join(", ")}>
                <Icon name="user" size={12} />
              </span>
            )}
            {slides.length > 1 && (
              <>
                <span className={styles.pvCount}>
                  {activeIndex + 1}/{slides.length}
                </span>
                <button className={`${styles.pvNav} ${styles.pvNavL}`} disabled={activeIndex === 0} onClick={() => setPvIndex((i) => Math.max(0, i - 1))}>
                  <Icon name="l" size={14} />
                </button>
                <button
                  className={`${styles.pvNav} ${styles.pvNavR}`}
                  disabled={activeIndex === slides.length - 1}
                  onClick={() => setPvIndex((i) => Math.min(slides.length - 1, i + 1))}
                >
                  <Icon name="r" size={14} />
                </button>
                <div className={styles.pvDots}>
                  {slides.map((_, i) => (
                    <i key={i} className={i === activeIndex ? styles.pvDotOn : styles.pvDot} />
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>
      <div className={styles.pvIcons}>
        <Icon name="heart" size={22} />
        {!d.commentsOff && <Icon name="comment" size={22} />}
        <Icon name="send" size={22} />
      </div>
      {!d.hideLikeCount && <div className={styles.pvLikes}>Be the first to like this</div>}
      <div className={styles.pvCaption}>
        <b>{handle}</b> {d.caption || <span className={styles.hint}>No caption yet</span>}
      </div>
      {d.aiLabel && <div className={styles.pvLocation}>AI info</div>}
    </div>
  );
}
function MediaPage({
  group,
  onAddMedia,
  onCreateFolder,
  onDeleteFolder,
  onMoveToFolder,
  onAddToPost,
  onDeleteMedia,
}: {
  group: Group;
  onAddMedia: (files: FileList, folderId?: string | null) => void;
  onCreateFolder: (name: string, alsoCreatePost?: boolean) => void;
  onDeleteFolder: (folderId: string) => void;
  onMoveToFolder: (photoId: string, folderId: string | null) => void;
  onAddToPost: (postId: string, photoId: string) => void;
  onDeleteMedia: (photoId: string) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [activeFolder, setActiveFolder] = useState("all");
  const [newFolderName, setNewFolderName] = useState("");
  const [newFolderAsPost, setNewFolderAsPost] = useState(false);
  const [folderDragOver, setFolderDragOver] = useState<string | null>(null);

  const pool = groupMediaPool(group);
  const shown = activeFolder === "all" ? pool : activeFolder === "unsorted" ? pool.filter((p) => !p.folderId) : pool.filter((p) => p.folderId === activeFolder);
  const postByFolderId = new Map(group.posts.filter((p) => !p.posted).map((p) => [p.folderId, p] as const));

  const submitFolder = (e: FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    onCreateFolder(newFolderName.trim(), newFolderAsPost);
    setNewFolderName("");
    setNewFolderAsPost(false);
  };

  const uploadFolderId = activeFolder === "all" || activeFolder === "unsorted" ? null : activeFolder;

  return (
    <div className={styles.home}>
      <h1>{group.name} · Media</h1>
      <p>
        {pool.length} {pool.length === 1 ? "photo" : "photos"}
      </p>

      <div className={styles.mediaLayout}>
        <aside className={styles.folderList}>
          <button className={`${styles.folderRow} ${activeFolder === "all" ? styles.folderRowOn : ""}`} onClick={() => setActiveFolder("all")}>
            <Icon name="layers" size={14} />
            <span className={styles.folderRowName}>All media</span>
            <span className={styles.hint}>{pool.length}</span>
          </button>
          <button
            className={`${styles.folderRow} ${activeFolder === "unsorted" ? styles.folderRowOn : ""} ${folderDragOver === "unsorted" ? styles.folderRowDrop : ""}`}
            onClick={() => setActiveFolder("unsorted")}
            onDragOver={(e) => {
              e.preventDefault();
              setFolderDragOver("unsorted");
            }}
            onDragLeave={() => setFolderDragOver((f) => (f === "unsorted" ? null : f))}
            onDrop={(e) => {
              e.preventDefault();
              setFolderDragOver(null);
              const id = e.dataTransfer.getData("text/plain");
              if (id) onMoveToFolder(id, null);
            }}
          >
            <Icon name="image" size={14} />
            <span className={styles.folderRowName}>Unsorted</span>
            <span className={styles.hint}>{pool.filter((p) => !p.folderId).length}</span>
          </button>
          {group.folders.map((folder) => (
            <button
              key={folder.id}
              className={`${styles.folderRow} ${activeFolder === folder.id ? styles.folderRowOn : ""} ${folderDragOver === folder.id ? styles.folderRowDrop : ""}`}
              onClick={() => setActiveFolder(folder.id)}
              onDragOver={(e) => {
                e.preventDefault();
                setFolderDragOver(folder.id);
              }}
              onDragLeave={() => setFolderDragOver((f) => (f === folder.id ? null : f))}
              onDrop={(e) => {
                e.preventDefault();
                setFolderDragOver(null);
                const id = e.dataTransfer.getData("text/plain");
                if (!id) return;
                onMoveToFolder(id, folder.id);
                const linkedPost = postByFolderId.get(folder.id);
                if (linkedPost) onAddToPost(linkedPost.id, id);
              }}
            >
              <Icon name="folder" size={14} />
              <span className={styles.folderRowName}>{folder.name}</span>
              <span className={styles.hint}>{pool.filter((p) => p.folderId === folder.id).length}</span>
              <span
                role="button"
                tabIndex={0}
                className={styles.folderDelete}
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteFolder(folder.id);
                }}
                title="Delete folder"
              >
                <Icon name="x" size={12} />
              </span>
            </button>
          ))}
          <form className={styles.newFolderRow} onSubmit={submitFolder}>
            <div className={styles.newFolderInputRow}>
              <input className={styles.input} value={newFolderName} onChange={(e) => setNewFolderName(e.target.value)} placeholder="New folder" />
              <button type="submit" className={styles.iconClose} title="Create folder" disabled={!newFolderName.trim()}>
                <Icon name="plus" size={14} />
              </button>
            </div>
            <label className={`${styles.switchRow} ${styles.newFolderAsPost}`}>
              <span>Also create a draft post</span>
              <input type="checkbox" className={styles.switch} checked={newFolderAsPost} onChange={(e) => setNewFolderAsPost(e.target.checked)} />
            </label>
          </form>
        </aside>

        <div className={styles.mediaMain}>
          <div className={styles.panelHead}>
            <span className={styles.hint}>Drag a photo onto a folder on the left to sort it</span>
            <button className={styles.btnGhost2} onClick={() => fileRef.current?.click()}>
              <Icon name="plus" size={14} /> Add photos
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => {
                if (e.target.files) onAddMedia(e.target.files, uploadFolderId);
                e.target.value = "";
              }}
            />
          </div>
          {shown.length === 0 ? (
            <div className={styles.mediaEmpty}>
              <Icon name="image" size={40} />
              <p>Nothing uploaded here yet — add some to get going.</p>
            </div>
          ) : (
            <div className={styles.mediaGrid}>
              {shown.map((photo) => (
                <div
                  key={photo.id}
                  className={styles.mediaThumb}
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData("text/plain", photo.id)}
                  title={photo.name}
                >
                  <PhotoThumb photo={photo} />
                  <span className={styles.trayTag}>{photo.uploadedBy}</span>
                  <button
                    type="button"
                    className={styles.mediaDelete}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (window.confirm("Delete this photo? This can't be undone.")) onDeleteMedia(photo.id);
                    }}
                    title="Delete photo"
                    aria-label={`Delete photo ${photo.name}`}
                  >
                    <Icon name="x" size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
