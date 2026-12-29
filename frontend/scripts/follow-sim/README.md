# Score-following simulator

Plays a MusicXML score (`.musicxml` or compressed `.mxl`) many times into the score follower
(`src/app/score/follow.ts`) the way people practise, and measures how well the cursor keeps up.
No browser needed; the score stays on your machine.

```sh
npm run simulate:follow -- ~/Downloads/piece.mxl                 # all hands, 200 runs each
npm run simulate:follow -- piece.mxl --hand right --runs 500 --seed 7
npm run simulate:follow -- piece.mxl --follower /path/to/other-follow.ts   # compare a variant
```

**Players** (chances per note or step): clean; slips and corrects; wrong notes and plays on;
leaves chord notes out; leaves single notes out; skips steps; goes back to repeat a passage;
beginner (all of it, no grace notes).

**Columns**
- *im Schritt*: share of played notes after which the cursor is where the player really is.
- *voraus*: the cursor is ahead of the player – what "skips too easily" feels like.
- *Sprünge vor/Lauf*: how often per run the cursor gets ahead.
- *verloren/Lauf*: how often the cursor is still 2+ steps behind 8 notes later.
- *„falsch“ bei richtigen/Lauf*: correct notes that were shown as wrong (the first note after a
  skip always is, until a second one confirms it).
- *bis zum Ende*: runs in which the follower reached the end (a chord note left out in the very
  last chord keeps it waiting).

The steps are read like OpenSheetMusicDisplay's cursor: one step per moment a note or rest
starts, simple repeats played twice (endings are not handled), tied notes once, grace notes as
optional notes, staff 1 = right hand.
