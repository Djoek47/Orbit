# make-v42 — Christmas update (next TestFlight)

**Branch tip:** `cursor/make-v42-c30d`
**Base:** TF 144 (1.3.1, iPad rework + change password)

## What's new since 144
### Christmas theme rework (opt-in, Settings › Seasonal theme or the Home card; Nov 30 → Jan 7)
- **Two Christmas nights:** cranberry red for coral and berry, pine green for sky and citrus.
  Header and tab bar take the night's color with a gold edge; header buttons turn gold.
- **Logo:** the Santa hat now sits on the roof's peak (brim arched over the apex, tip and
  pompom flopping right). Snow-white roof, gold star, house in the other Christmas color.
- **Animated, all off under Reduce Motion:**
  - Rudolph's sleigh crosses the sky ~7 s after the tabs open, then about once a minute
    (three reindeer, Rudolph's nose glowing, a gold sparkle trail).
  - An elf (lutin) peeks over the tab bar every ~34 s, looks around and ducks down.
  - Snow in three depths (far dots, mid and near flakes).
  - Twinkling lights hanging just under the header.
  - Candy-cane stripes drifting on Today's Tasks progress bar.
- **Snow drift with icicles** along the top of the tab bar.
- **Home countdown card:** "N sleeps until Christmas" with an advent row (Dec 1–24, today a
  twinkling star), Christmas Eve, Merry Christmas, then days until New Year.
- **New mascots per color:** snowman (sky), gingerbread man (citrus), Rudolph (coral), elf (berry).
- **New Mojis:** reindeer, elf, snowman, gingerbread, candy cane, ornament, cocoa, stocking, sled.

### Christmas rewards
- "Christmas specials" shelf in Mint a reward while the season is on: hot cocoa, Christmas
  cookies, Christmas movie, special ornament, lights drive, snowman, gingerbread house,
  sledding, stocking stuffer, open one present early, New Year countdown.
- Their pictures also resolve from the title, so other devices show them right.

### iOS 27 SDK (Apple warning 90725)
- iOS builds move to the `macos-tahoe-26.6-xcode-27.2` image (Xcode 27.2, iOS 27 SDK).
- `expo-build-properties` added with `ios.enableSceneSupport: true` (UIKit scene life cycle,
  required for Xcode 27 builds on SDK 57). Prebuild verified: scene manifest in Info.plist.
- **Test on TestFlight:** cold launch, push notification taps, deep links (invite / delete
  account), app icon switch, Apple sign-in. These are the paths the scene change touches.

## Checks
| Check | Result |
|---|---|
| `tsc` | OK |
| moji / seasonal / reward-look / reward-packages / adaptive tests | PASS |
| `expo prebuild -p ios` with scene support | OK |
| Web preview, phone + iPad, both nights | Checked by screenshot |
