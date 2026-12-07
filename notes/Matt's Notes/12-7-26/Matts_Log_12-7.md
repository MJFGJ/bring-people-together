# Matts_Log_12-7

Postit: findings from the weekend user test on the live `/postit` build.

## 2026-12-07 — Weekend user test findings

The user test over the weekend helped me identify several things that weren't obvious from building and testing the app myself:

1. **Media folders should be able to become draft posts.** When creating a folder on the Media page, people expected an option for that folder to also become a draft post. Right now the two are separate, so you end up organizing the same photos twice: once into a folder and again into a post.
2. **Some of the cursor colors don't have good contrast.** A few of the assigned colors were hard to see against the background, so it wasn't always clear whose cursor was whose, or even where a cursor was.
3. **The preview grid button just looks like the Instagram icon.** Because of this, no one knew what it did. People read it as a link out to Instagram rather than a way to preview the grid, so it needs a clearer icon, a label, or a tooltip.
4. **The dark muddy pink made labels hard to read.** Text sitting on that pink didn't have enough contrast, which made the labels a struggle to read.
5. **It was hard to tell which post to go into.** The post name only showed up on hover, so people had to mouse over each card to find the one they wanted. The name needs to be visible all the time.
6. **People had no idea the groups pill container brought them back to group select.** Nothing about it suggested it was clickable or that it was the way back to switching groups, so people either didn't find it or clicked it by accident.
7. **Comments seemed useless next to Chat.** With Chat available, testers didn't see a reason to use Comments. They felt redundant, so I either need to define a clear, different job for Comments (for example, feedback pinned to a specific photo or post) or merge them into Chat.

### Status

- Already addressed in recent commits: **#1** (a new media folder can now also create its draft post), **#4** (restored the darker pink panel with white text for contrast), and **#5** (card titles are no longer hover-only).
- Still open: **#2** cursor color contrast, **#3** preview grid icon, **#6** groups pill affordance, **#7** Comments vs. Chat.

### Next round to fix

- Audit the cursor/profile colors against both light and dark backgrounds for contrast.
- Redesign or label the preview grid button so it doesn't read as the Instagram logo.
- Make the groups pill clearly read as "switch group" (icon, label, or hover state).
- Decide what Comments are for, or fold them into Chat.
