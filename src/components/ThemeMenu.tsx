import { ChoiceMenu, type MenuIcon } from "@/components/ChoiceMenu"
import { preloadInkMap, preloadPineStatus } from "@/components/Hero"
import {
  AutoIcon,
  BambooIcon,
  EyeOffSceneIcon,
  GhostIcon,
  GhostOffIcon,
  KoiIcon,
  KoiOffIcon,
  MoonIcon,
  PineIcon,
  PlumIcon,
  SunIcon,
} from "@/components/icons"
import type { SceneChoice, SceneId } from "@/components/SceneStage"
import { preloadBamboo } from "@/lib/bamboo"
import { preloadPond } from "@/lib/pond"
import { preloadRealm } from "@/lib/realm"

export type ThemeChoice = "light" | "dark" | "auto"
export type { SceneChoice, SceneId }

const CHOICES = [
  { value: "light", label: "浅色", Icon: SunIcon },
  { value: "dark", label: "深色", Icon: MoonIcon },
  { value: "auto", label: "跟随系统", Icon: AutoIcon },
] as const

const SCENES = [
  { value: "wraith", label: "幽灵", Icon: GhostIcon },
  { value: "pond", label: "锦鲤", Icon: KoiIcon },
  { value: "bamboo", label: "墨竹", Icon: BambooIcon },
  { value: "plum", label: "红梅", Icon: PlumIcon },
  { value: "pine", label: "苍松", Icon: PineIcon },
  { value: "off", label: "收起", Icon: null },
] as const

// Round header icon button shared by both palette and scene menus.
const ICON_BUTTON =
  "inline-flex size-10 items-center sm:size-8 justify-center rounded-full text-muted-foreground transition-colors outline-none hover:bg-secondary hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-focus"

/**
 * The visitor's palette: light, dark, or follow system.
 */
export function ThemeMenu({ choice, onPick }: { choice: ThemeChoice; onPick: (choice: ThemeChoice) => void }) {
  const current = CHOICES.find((c) => c.value === choice)!
  return (
    <ChoiceMenu
      label="配色"
      title={`配色：${current.label}`}
      value={choice}
      items={CHOICES}
      onPick={(next) => onPick(next)}
      buttonClassName={ICON_BUTTON}
    >
      <current.Icon className="size-[18px]" />
    </ChoiceMenu>
  )
}

/**
 * The visitor's scene menu using ChoiceMenu: 5 themes (ghost, koi pond,
 * bamboo, plum, pine) plus collapse, matching the upstream Glyphscape popover.
 */
export function SceneMenu({
  choice,
  lastScene,
  onPick,
}: {
  choice: SceneChoice
  lastScene: SceneId
  onPick: (choice: SceneChoice) => void
}) {
  const offIcon: MenuIcon = lastScene === "wraith" ? GhostOffIcon : lastScene === "pond" ? KoiOffIcon : EyeOffSceneIcon
  const current = SCENES.find((s) => s.value === choice)!
  const CurrentIcon = current.Icon ?? offIcon
  const items = SCENES.map((item) => ({ ...item, Icon: item.Icon ?? offIcon }))
  return (
    <ChoiceMenu
      label="场景"
      title={`场景：${current.label}`}
      value={choice}
      items={items}
      onPick={(next) => onPick(next)}
      onOpen={() => {
        preloadRealm()
        preloadPond()
        preloadBamboo()
        preloadInkMap()
        preloadPineStatus()
      }}
      buttonClassName={ICON_BUTTON}
    >
      <CurrentIcon className="size-[18px]" />
    </ChoiceMenu>
  )
}
