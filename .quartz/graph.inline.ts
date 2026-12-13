import type { ContentDetails } from "../../plugins/emitters/contentIndex"
import {
  SimulationNodeDatum,
  SimulationLinkDatum,
  Simulation,
  forceSimulation,
  forceManyBody,
  forceLink,
  forceCollide,
  forceRadial,
  forceX,
  forceY,
  zoomIdentity,
  ZoomBehavior,
  select,
  drag,
  zoom,
} from "d3"
import { Text, Graphics, Application, Container, Circle } from "pixi.js"
import { Group as TweenGroup, Tween as Tweened } from "@tweenjs/tween.js"
import { registerEscapeHandler, removeAllChildren } from "./util"
import { FullSlug, SimpleSlug, getFullSlug, resolveRelative, simplifySlug } from "../../util/path"
import { D3Config } from "../Graph"

type TopicGroup = "desync" | "tunnel" | "core" | "diag" | "mods"

type GraphicsInfo = {
  color: string
  gfx: Graphics
  alpha: number
  active: boolean
}

type NodeData = {
  id: SimpleSlug
  text: string
  tags: string[]
  group: TopicGroup
} & SimulationNodeDatum

type SimpleLinkData = {
  source: SimpleSlug
  target: SimpleSlug
}

type LinkData = {
  source: NodeData
  target: NodeData
} & SimulationLinkDatum<NodeData>

type LinkRenderData = GraphicsInfo & {
  simulationData: LinkData
  width: number
}

type NodeRenderData = GraphicsInfo & {
  simulationData: NodeData
  label: Text
  degree: number
  radius: number
}

type TweenNode = {
  update: (time: number) => void
  stop: () => void
}

type ThemePalette = {
  groups: Record<TopicGroup, string>
  linkBase: string
  bgSurface: string
  labelColor: string
  haloStroke: string
}

const TOPIC_META: { id: TopicGroup; label: string }[] = [
  { id: "desync", label: "Десинк и обход" },
  { id: "tunnel", label: "Туннель" },
  { id: "core", label: "Маршруты и ядро" },
  { id: "diag", label: "Диагностика" },
  { id: "mods", label: "Моды и разработка" },
]

// Палитры совпадают со встроенными темами NetZapret и стендом разработчика.
const DARK_PALETTE: ThemePalette = {
  groups: {
    desync: "#3FB950",
    tunnel: "#58A6FF",
    core: "#39C5CF",
    diag: "#E3B341",
    mods: "#BC8CFF",
  },
  linkBase: "#545D68",
  bgSurface: "#161B22",
  labelColor: "#E6EDF3",
  haloStroke: "#F0F6FC",
}

const LIGHT_PALETTE: ThemePalette = {
  groups: {
    desync: "#1A7F37",
    tunnel: "#0969DA",
    core: "#0E7C86",
    diag: "#9A6700",
    mods: "#8250DF",
  },
  linkBase: "#BCC4CE",
  bgSurface: "#FFFFFF",
  labelColor: "#1F2328",
  haloStroke: "#0D1117",
}

function getPalette(): ThemePalette {
  const theme = document.documentElement.getAttribute("saved-theme")
  return theme === "light" ? LIGHT_PALETTE : DARK_PALETTE
}

function decodeSlugSafe(slug: string): string {
  try {
    return decodeURIComponent(slug)
  } catch {
    return slug
  }
}

function classifyNode(id: SimpleSlug, tags: string[]): TopicGroup {
  const decoded = decodeSlugSafe(id)
  const tagSet = new Set(tags)
  if (
    decoded.startsWith("Туннель/") ||
    (tagSet.has("туннель") &&
      !tagSet.has("десинк") &&
      !tagSet.has("моды") &&
      !tagSet.has("диагностика"))
  ) {
    return "tunnel"
  }
  if (tagSet.has("моды") || tagSet.has("разработка") || tagSet.has("обновления")) {
    return "mods"
  }
  if (tagSet.has("диагностика") || tagSet.has("разбор") || tagSet.has("аудит")) {
    return "diag"
  }
  if (
    tagSet.has("десинк") ||
    tagSet.has("пресеты") ||
    tagSet.has("прокси") ||
    tagSet.has("случаи")
  ) {
    return "desync"
  }
  return "core"
}

const localStorageKey = "graph-visited"
function addToVisited(slug: SimpleSlug) {
  const visited = new Set<SimpleSlug>(JSON.parse(localStorage.getItem(localStorageKey) ?? "[]"))
  visited.add(slug)
  localStorage.setItem(localStorageKey, JSON.stringify([...visited]))
}

async function renderGraph(
  graph: HTMLElement,
  fullSlug: FullSlug,
  options?: { onClose?: () => void },
) {
  const slug = simplifySlug(fullSlug)
  const palette = getPalette()
  removeAllChildren(graph)

  const {
    drag: enableDrag,
    zoom: enableZoom,
    depth,
    scale,
    repelForce,
    centerForce,
    linkDistance,
    fontSize,
    opacityScale,
    removeTags,
    showTags,
    focusOnHover,
    enableRadial,
  } = JSON.parse(graph.dataset["cfg"]!) as D3Config

  const isGlobal = depth < 0
  const isIndexLocal = !isGlobal && (slug === "/" || slug === ("index" as SimpleSlug))

  const data: Map<SimpleSlug, ContentDetails> = new Map(
    Object.entries<ContentDetails>(await fetchData).map(([k, v]) => [
      simplifySlug(k as FullSlug),
      v,
    ]),
  )

  // Главная (оглавление) ссылается почти на все статьи и превращает граф в паутину из спиц,
  // а служебная памятка по стилю вики изолирована от тематических статей.
  const shouldExclude = (id: SimpleSlug): boolean => {
    if (id === "/" || id === ("index" as SimpleSlug)) return true
    if (id === slug) return false
    const nodeTags = data.get(id)?.tags ?? []
    return nodeTags.includes("служебное")
  }

  const links: SimpleLinkData[] = []
  const tags: SimpleSlug[] = []
  const validLinks = new Set([...data.keys()].filter((id) => !shouldExclude(id)))
  const seenEdges = new Set<string>()
  const tweens = new Map<string, TweenNode>()

  for (const [source, details] of data.entries()) {
    if (!validLinks.has(source)) continue
    const outgoing = details.links ?? []

    for (const destRaw of outgoing) {
      const dest = simplifySlug(destRaw as FullSlug)
      if (dest === source || !validLinks.has(dest)) continue
      const edgeKey = source < dest ? `${source}\0${dest}` : `${dest}\0${source}`
      if (!seenEdges.has(edgeKey)) {
        seenEdges.add(edgeKey)
        links.push({ source, target: dest })
      }
    }

    if (showTags) {
      const localTags = details.tags
        .filter((tag) => !removeTags.includes(tag))
        .map((tag) => simplifySlug(("tags/" + tag) as FullSlug))

      tags.push(...localTags.filter((tag) => !tags.includes(tag)))
      for (const tag of localTags) {
        links.push({ source, target: tag })
      }
    }
  }

  const neighbourhood = new Set<SimpleSlug>()
  if (depth >= 0 && !isIndexLocal && validLinks.has(slug)) {
    let remainingDepth = depth
    const wl: (SimpleSlug | "__SENTINEL")[] = [slug, "__SENTINEL"]
    while (remainingDepth >= 0 && wl.length > 0) {
      const cur = wl.shift()!
      if (cur === "__SENTINEL") {
        remainingDepth--
        wl.push("__SENTINEL")
      } else if (!neighbourhood.has(cur)) {
        neighbourhood.add(cur)
        const outgoing = links.filter((l) => l.source === cur)
        const incoming = links.filter((l) => l.target === cur)
        wl.push(...outgoing.map((l) => l.target), ...incoming.map((l) => l.source))
      }
    }
  } else {
    validLinks.forEach((id) => neighbourhood.add(id))
    if (showTags) tags.forEach((tag) => neighbourhood.add(tag))
  }

  const nodes: NodeData[] = [...neighbourhood].map((url) => {
    const details = data.get(url)
    const text = url.startsWith("tags/") ? "#" + url.substring(5) : (details?.title ?? url)
    const nodeTags = details?.tags ?? []
    return {
      id: url,
      text,
      tags: nodeTags,
      group: classifyNode(url, nodeTags),
    }
  })

  const nodeById = new Map(nodes.map((n) => [n.id, n]))
  const graphData: { nodes: NodeData[]; links: LinkData[] } = {
    nodes,
    links: links
      .filter((l) => neighbourhood.has(l.source) && neighbourhood.has(l.target))
      .map((l) => ({
        source: nodeById.get(l.source)!,
        target: nodeById.get(l.target)!,
      })),
  }

  const degreeMap = new Map<SimpleSlug, number>()
  for (const n of graphData.nodes) {
    degreeMap.set(n.id, 0)
  }
  for (const l of graphData.links) {
    degreeMap.set(l.source.id, (degreeMap.get(l.source.id) ?? 0) + 1)
    degreeMap.set(l.target.id, (degreeMap.get(l.target.id) ?? 0) + 1)
  }

  function nodeRadius(d: NodeData): number {
    const deg = degreeMap.get(d.id) ?? 0
    if (isGlobal) return 5.5 + Math.sqrt(deg) * 1.6
    if (isIndexLocal) return 3.6 + Math.sqrt(deg) * 1.05
    return 4.5 + Math.sqrt(deg) * 1.25
  }

  const width = Math.max(graph.offsetWidth, 230)
  const height = Math.max(graph.offsetHeight, 230)
  const aspect = height / Math.max(width, 1)

  const chargeStrength = (isGlobal ? -540 : isIndexLocal ? -155 : -250) * repelForce
  const collidePad = isGlobal ? 56 : isIndexLocal ? 11 : 32
  const centerPull = (isGlobal ? 0.24 : 0.34) * centerForce

  const simulation: Simulation<NodeData, LinkData> = forceSimulation<NodeData>(graphData.nodes)
    .force("charge", forceManyBody<NodeData>().strength(chargeStrength))
    .force(
      "link",
      forceLink<NodeData, LinkData>(graphData.links)
        .distance(isIndexLocal ? linkDistance * 0.65 : linkDistance)
        .strength(isGlobal ? 0.22 : 0.4),
    )
    .force(
      "collide",
      forceCollide<NodeData>((n) => nodeRadius(n) + collidePad).iterations(5),
    )
    .force("x", forceX<NodeData>(0).strength(isGlobal ? centerPull * aspect * 0.42 : centerPull * aspect))
    .force("y", forceY<NodeData>(0).strength(isGlobal ? centerPull * 1.35 : centerPull))

  if (enableRadial) {
    const radialRadius = (Math.min(width, height) / 2) * 0.78
    simulation.force("radial", forceRadial(radialRadius).strength(0.18))
  }

  // Прогреваем раскладку до первого кадра, чтобы граф открывался сразу разложенным и вписанным.
  simulation.tick(180)
  simulation.alpha(0.06)

  const bodyFont =
    getComputedStyle(document.documentElement).getPropertyValue("--bodyFont").trim() ||
    "Manrope, sans-serif"

  const nodeColor = (d: NodeData): string => palette.groups[d.group]

  let hoveredNodeId: string | null = null
  let activeTopicFilter: TopicGroup | null = null
  let lockedTopicFilter: TopicGroup | null = null
  let hoveredNeighbours: Set<string> = new Set()
  const linkRenderData: LinkRenderData[] = []
  const nodeRenderData: NodeRenderData[] = []

  const effectiveTopic = (): TopicGroup | null => activeTopicFilter ?? lockedTopicFilter

  function updateHoverInfo(newHoveredId: string | null) {
    hoveredNodeId = newHoveredId
    const topic = effectiveTopic()

    if (newHoveredId !== null) {
      hoveredNeighbours = new Set([newHoveredId])
      for (const l of linkRenderData) {
        const ld = l.simulationData
        const hit = ld.source.id === newHoveredId || ld.target.id === newHoveredId
        if (hit) {
          hoveredNeighbours.add(ld.source.id)
          hoveredNeighbours.add(ld.target.id)
        }
        l.active = hit
      }
      for (const n of nodeRenderData) {
        n.active = hoveredNeighbours.has(n.simulationData.id)
      }
      return
    }

    if (topic !== null) {
      hoveredNeighbours = new Set()
      for (const n of nodeRenderData) {
        n.active = n.simulationData.group === topic
        if (n.active) hoveredNeighbours.add(n.simulationData.id)
      }
      for (const l of linkRenderData) {
        const ld = l.simulationData
        l.active = ld.source.group === topic && ld.target.group === topic
      }
      return
    }

    hoveredNeighbours = new Set()
    for (const n of nodeRenderData) {
      n.active = false
    }
    for (const l of linkRenderData) {
      l.active = false
    }
  }

  let dragStartTime = 0
  let dragging = false
  let currentTransform = zoomIdentity

  const baseLinkAlpha = isGlobal ? 0.46 : isIndexLocal ? 0.44 : 0.56

  function computeBaseLabelAlpha(n: NodeRenderData, k: number): number {
    if (isGlobal) {
      const scaled = k * Math.max(opacityScale * 0.72, 0.85)
      if (scaled >= 0.65) return 0.9
      if (n.degree >= 11) return 0.84
      return Math.max(0.32, (scaled - 0.28) / 0.42)
    }
    if (isIndexLocal) {
      // В мини-карте на главной (250×250) в покое оставляем чистое созвездие точек,
      // а названия показываются при наведении на узел.
      return 0
    }
    if (n.simulationData.id === slug) return 0.98
    return 0.82
  }

  function renderLinks() {
    tweens.get("link")?.stop()
    const tweenGroup = new TweenGroup()
    const hasFocus = hoveredNodeId !== null || effectiveTopic() !== null
    const focusColor =
      hoveredNodeId !== null
        ? (nodeRenderData.find((n) => n.simulationData.id === hoveredNodeId)?.color ??
          palette.groups.desync)
        : effectiveTopic() !== null
          ? palette.groups[effectiveTopic()!]
          : palette.linkBase

    for (const l of linkRenderData) {
      let alpha = baseLinkAlpha
      let targetWidth = 1
      if (hasFocus) {
        alpha = l.active ? 0.82 : 0.05
        targetWidth = l.active ? 1.65 : 0.9
      }

      l.color = l.active ? focusColor : palette.linkBase
      tweenGroup.add(new Tweened<LinkRenderData>(l).to({ alpha, width: targetWidth }, 180))
    }

    tweenGroup.getAll().forEach((tw) => tw.start())
    tweens.set("link", {
      update: tweenGroup.update.bind(tweenGroup),
      stop() {
        tweenGroup.getAll().forEach((tw) => tw.stop())
      },
    })
  }

  function renderLabels() {
    tweens.get("label")?.stop()
    const tweenGroup = new TweenGroup()

    const defaultScale = 1 / scale
    const hoverScale = defaultScale * 1.12
    const neighbourScale = defaultScale * 1.03
    const hasFocus = hoveredNodeId !== null || effectiveTopic() !== null

    for (const n of nodeRenderData) {
      const nodeId = n.simulationData.id
      let targetAlpha = computeBaseLabelAlpha(n, currentTransform.k)
      let targetScale = defaultScale

      if (hoveredNodeId === nodeId) {
        targetAlpha = 1
        targetScale = hoverScale
      } else if (hasFocus && focusOnHover) {
        if (n.active) {
          targetAlpha = 0.96
          targetScale = neighbourScale
        } else {
          targetAlpha = isIndexLocal ? 0 : 0.08
          targetScale = defaultScale
        }
      }

      tweenGroup.add(
        new Tweened<Text>(n.label).to(
          {
            alpha: targetAlpha,
            scale: { x: targetScale, y: targetScale },
          },
          150,
        ),
      )
    }

    tweenGroup.getAll().forEach((tw) => tw.start())
    tweens.set("label", {
      update: tweenGroup.update.bind(tweenGroup),
      stop() {
        tweenGroup.getAll().forEach((tw) => tw.stop())
      },
    })
  }

  function renderNodes() {
    tweens.get("hover")?.stop()
    const tweenGroup = new TweenGroup()
    const hasFocus = hoveredNodeId !== null || effectiveTopic() !== null

    for (const n of nodeRenderData) {
      let alpha = 1
      if (hasFocus && focusOnHover) {
        alpha = n.active ? 1 : 0.14
      }
      tweenGroup.add(new Tweened<Graphics>(n.gfx, tweenGroup).to({ alpha }, 180))
    }

    tweenGroup.getAll().forEach((tw) => tw.start())
    tweens.set("hover", {
      update: tweenGroup.update.bind(tweenGroup),
      stop() {
        tweenGroup.getAll().forEach((tw) => tw.stop())
      },
    })
  }

  function renderPixiFromD3() {
    renderNodes()
    renderLinks()
    renderLabels()
  }

  tweens.forEach((tween) => tween.stop())
  tweens.clear()

  const app = new Application()
  await app.init({
    width,
    height,
    antialias: true,
    autoStart: false,
    autoDensity: true,
    backgroundAlpha: 0,
    preference: "webgpu",
    resolution: window.devicePixelRatio,
    eventMode: "static",
  })
  graph.appendChild(app.canvas)

  const stage = app.stage
  stage.interactive = false

  const linkContainer = new Container<Graphics>({ zIndex: 1, isRenderGroup: true })
  const nodesContainer = new Container<Graphics>({ zIndex: 2, isRenderGroup: true })
  const labelsContainer = new Container<Text>({ zIndex: 3, isRenderGroup: true })
  stage.addChild(linkContainer, nodesContainer, labelsContainer)

  const labelFontSize = Math.round(fontSize * (isGlobal ? 15 : 14.5) * 10) / 10
  const labelResolution = Math.min(window.devicePixelRatio * 2, 4)

  for (const n of graphData.nodes) {
    const nodeId = n.id
    const deg = degreeMap.get(nodeId) ?? 0
    const radius = nodeRadius(n)
    const fillCol = nodeColor(n)
    const isCurrent = nodeId === slug

    const label = new Text({
      interactive: false,
      eventMode: "none",
      text: n.text,
      alpha: 0,
      anchor: { x: 0.5, y: 0 },
      style: {
        fontSize: labelFontSize,
        fontWeight: isCurrent ? "700" : "500",
        fill: palette.labelColor,
        fontFamily: bodyFont,
        align: "center",
        wordWrap: true,
        wordWrapWidth: isGlobal ? 132 : 106,
        lineHeight: labelFontSize * 1.22,
        stroke: {
          color: palette.bgSurface,
          width: isGlobal ? 3.8 : 3,
          join: "round",
        },
      },
      resolution: labelResolution,
    })
    label.scale.set(1 / scale)

    const gfx = new Graphics({
      interactive: true,
      label: nodeId,
      eventMode: "static",
      hitArea: new Circle(0, 0, Math.max(radius + 7, 13)),
      cursor: "pointer",
    })

    if (isCurrent) {
      gfx.circle(0, 0, radius + 5.5).fill({ color: fillCol, alpha: 0.24 })
    }

    gfx
      .circle(0, 0, radius)
      .fill({ color: fillCol })
      .stroke({ width: isCurrent ? 2 : 1.5, color: isCurrent ? palette.haloStroke : palette.bgSurface })
      .on("pointerover", () => {
        updateHoverInfo(nodeId)
        if (!dragging) {
          renderPixiFromD3()
        }
      })
      .on("pointerleave", () => {
        updateHoverInfo(null)
        if (!dragging) {
          renderPixiFromD3()
        }
      })

    nodesContainer.addChild(gfx)
    labelsContainer.addChild(label)

    const nodeRenderDatum: NodeRenderData = {
      simulationData: n,
      gfx,
      label,
      color: fillCol,
      alpha: 1,
      active: false,
      degree: deg,
      radius,
    }
    label.alpha = computeBaseLabelAlpha(nodeRenderDatum, 1)
    nodeRenderData.push(nodeRenderDatum)
  }

  for (const l of graphData.links) {
    const gfx = new Graphics({ interactive: false, eventMode: "none" })
    linkContainer.addChild(gfx)

    linkRenderData.push({
      simulationData: l,
      gfx,
      color: palette.linkBase,
      alpha: baseLinkAlpha,
      active: false,
      width: 1,
    })
  }

  const navigateToNode = (nodeId: SimpleSlug) => {
    options?.onClose?.()
    const targ = resolveRelative(fullSlug, nodeId)
    window.spaNavigate(new URL(targ, window.location.toString()))
  }

  let initialDragPos: { x: number; y: number } | null = null
  if (enableDrag) {
    select<HTMLCanvasElement, NodeData | undefined>(app.canvas).call(
      drag<HTMLCanvasElement, NodeData | undefined>()
        .container(() => app.canvas)
        .subject(() => graphData.nodes.find((n) => n.id === hoveredNodeId))
        .on("start", function dragstarted(event) {
          if (!event.active) simulation.alphaTarget(0.35).restart()
          event.subject.fx = event.subject.x
          event.subject.fy = event.subject.y
          initialDragPos = { x: event.subject.x ?? 0, y: event.subject.y ?? 0 }
          dragStartTime = Date.now()
          dragging = true
        })
        .on("drag", function dragged(event) {
          if (!initialDragPos) return
          event.subject.fx = initialDragPos.x + (event.x - initialDragPos.x) / currentTransform.k
          event.subject.fy = initialDragPos.y + (event.y - initialDragPos.y) / currentTransform.k
        })
        .on("end", function dragended(event) {
          if (!event.active) simulation.alphaTarget(0)
          event.subject.fx = null
          event.subject.fy = null
          initialDragPos = null
          dragging = false

          if (Date.now() - dragStartTime < 350) {
            const node = graphData.nodes.find((n) => n.id === event.subject.id)
            if (node) navigateToNode(node.id)
          }
        }),
    )
  } else {
    for (const node of nodeRenderData) {
      node.gfx.on("click", () => {
        navigateToNode(node.simulationData.id)
      })
    }
  }

  let zoomBehavior: ZoomBehavior<HTMLCanvasElement, NodeData> | null = null
  if (enableZoom) {
    zoomBehavior = zoom<HTMLCanvasElement, NodeData>()
      .extent([
        [0, 0],
        [width, height],
      ])
      .scaleExtent([0.35, 3.5])
      .on("zoom", ({ transform }) => {
        currentTransform = transform
        stage.scale.set(transform.k, transform.k)
        stage.position.set(transform.x, transform.y)

        if (hoveredNodeId === null && effectiveTopic() === null) {
          for (const n of nodeRenderData) {
            n.label.alpha = computeBaseLabelAlpha(n, transform.k)
          }
        }
      })

    select<HTMLCanvasElement, NodeData>(app.canvas).call(zoomBehavior)
  }

  function computeFitTransform() {
    if (graphData.nodes.length === 0) return zoomIdentity
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    for (const n of graphData.nodes) {
      const nx = n.x ?? 0
      const ny = n.y ?? 0
      if (nx < minX) minX = nx
      if (nx > maxX) maxX = nx
      if (ny < minY) minY = ny
      if (ny > maxY) maxY = ny
    }

    const padX = isGlobal ? 115 : 68
    const padY = isGlobal ? 95 : 52
    const graphW = Math.max(maxX - minX + padX * 2, 120)
    const graphH = Math.max(maxY - minY + padY * 2, 120)
    const maxK = isGlobal ? 1.15 : 1.05
    const fitK = Math.max(0.42, Math.min(width / graphW, height / graphH, maxK))

    const cx = (minX + maxX) / 2 + width / 2
    const cy = (minY + maxY) / 2 + height / 2
    const tx = width / 2 - cx * fitK
    const ty = height / 2 - cy * fitK - (isGlobal ? 16 : 0)
    return zoomIdentity.translate(tx, ty).scale(fitK)
  }

  function applyFitView() {
    const target = computeFitTransform()
    if (zoomBehavior) {
      select<HTMLCanvasElement, NodeData>(app.canvas).call(zoomBehavior.transform, target)
    } else {
      currentTransform = target
      stage.scale.set(target.k, target.k)
      stage.position.set(target.x, target.y)
    }
  }

  applyFitView()

  // Оверлей управления и легенды — только для полноэкранной карты связей.
  if (isGlobal) {
    const legend = document.createElement("div")
    legend.className = "nz-graph-legend"

    const controls = document.createElement("div")
    controls.className = "nz-graph-controls"

    const resetBtn = document.createElement("button")
    resetBtn.type = "button"
    resetBtn.className = "nz-graph-btn"
    resetBtn.textContent = "Вписать"
    resetBtn.title = "Сбросить масштаб и центрировать карту"
    resetBtn.addEventListener("click", (e) => {
      e.stopPropagation()
      lockedTopicFilter = null
      activeTopicFilter = null
      legend.querySelectorAll(".nz-graph-legend-item").forEach((el) => el.classList.remove("locked"))
      updateHoverInfo(null)
      renderPixiFromD3()
      applyFitView()
    })

    const closeBtn = document.createElement("button")
    closeBtn.type = "button"
    closeBtn.className = "nz-graph-btn nz-graph-btn-close"
    closeBtn.setAttribute("aria-label", "Закрыть граф")
    closeBtn.textContent = "✕"
    closeBtn.title = "Закрыть (Esc)"
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation()
      options?.onClose?.()
    })

    controls.append(resetBtn, closeBtn)
    graph.appendChild(controls)

    for (const meta of TOPIC_META) {
      const item = document.createElement("button")
      item.type = "button"
      item.className = "nz-graph-legend-item"
      item.title = `Подсветить раздел «${meta.label}»`

      const dot = document.createElement("span")
      dot.className = "nz-graph-legend-dot"
      dot.style.backgroundColor = palette.groups[meta.id]

      const textSpan = document.createElement("span")
      textSpan.textContent = meta.label

      item.append(dot, textSpan)
      item.addEventListener("mouseenter", () => {
        activeTopicFilter = meta.id
        updateHoverInfo(null)
        renderPixiFromD3()
      })
      item.addEventListener("mouseleave", () => {
        activeTopicFilter = null
        updateHoverInfo(null)
        renderPixiFromD3()
      })
      item.addEventListener("click", (e) => {
        e.stopPropagation()
        lockedTopicFilter = lockedTopicFilter === meta.id ? null : meta.id
        legend.querySelectorAll(".nz-graph-legend-item").forEach((el) => {
          el.classList.toggle("locked", el === item && lockedTopicFilter === meta.id)
        })
        updateHoverInfo(null)
        renderPixiFromD3()
      })

      legend.appendChild(item)
    }
    graph.appendChild(legend)

    const hint = document.createElement("div")
    hint.className = "nz-graph-hint"
    hint.textContent = "Колёсико — масштаб · клик — открыть статью · Esc — закрыть"
    graph.appendChild(hint)
  }

  let stopAnimation = false
  function animate(time: number) {
    if (stopAnimation) return
    for (const n of nodeRenderData) {
      const { x, y } = n.simulationData
      if (x === undefined || y === undefined) continue
      const sx = x + width / 2
      const sy = y + height / 2
      n.gfx.position.set(sx, sy)
      n.label.position.set(sx, sy + n.radius + (isGlobal ? 6 : 4))
    }

    for (const l of linkRenderData) {
      const ld = l.simulationData
      l.gfx.clear()
      if (l.alpha <= 0.01) continue
      l.gfx.moveTo((ld.source.x ?? 0) + width / 2, (ld.source.y ?? 0) + height / 2)
      l.gfx
        .lineTo((ld.target.x ?? 0) + width / 2, (ld.target.y ?? 0) + height / 2)
        .stroke({ alpha: l.alpha, width: l.width, color: l.color })
    }

    tweens.forEach((t) => t.update(time))
    app.renderer.render(stage)
    requestAnimationFrame(animate)
  }

  requestAnimationFrame(animate)
  return () => {
    stopAnimation = true
    simulation.stop()
    tweens.forEach((tween) => tween.stop())
    tweens.clear()
    app.destroy()
  }
}

let localGraphCleanups: (() => void)[] = []
let globalGraphCleanups: (() => void)[] = []

function cleanupLocalGraphs() {
  for (const cleanup of localGraphCleanups) {
    cleanup()
  }
  localGraphCleanups = []
}

function cleanupGlobalGraphs() {
  for (const cleanup of globalGraphCleanups) {
    cleanup()
  }
  globalGraphCleanups = []
}

document.addEventListener("nav", async (e: CustomEventMap["nav"]) => {
  const slug = e.detail.url
  addToVisited(simplifySlug(slug))

  async function renderLocalGraph() {
    cleanupLocalGraphs()
    const localGraphContainers = document.getElementsByClassName("graph-container")
    for (const container of localGraphContainers) {
      localGraphCleanups.push(await renderGraph(container as HTMLElement, slug))
    }
  }

  await renderLocalGraph()
  const handleThemeChange = () => {
    void renderLocalGraph()
  }

  document.addEventListener("themechange", handleThemeChange)
  window.addCleanup(() => {
    document.removeEventListener("themechange", handleThemeChange)
  })

  const containers = [...document.getElementsByClassName("global-graph-outer")] as HTMLElement[]

  function hideGlobalGraph() {
    cleanupGlobalGraphs()
    for (const container of containers) {
      container.classList.remove("active")
      const sidebar = container.closest(".sidebar") as HTMLElement
      if (sidebar) {
        sidebar.style.zIndex = ""
      }
    }
  }

  async function renderGlobalGraph() {
    cleanupGlobalGraphs()
    const currentSlug = getFullSlug(window)
    for (const container of containers) {
      container.classList.add("active")
      const sidebar = container.closest(".sidebar") as HTMLElement
      if (sidebar) {
        sidebar.style.zIndex = "1"
      }

      const graphContainer = container.querySelector(".global-graph-container") as HTMLElement
      registerEscapeHandler(container, hideGlobalGraph)
      if (graphContainer) {
        globalGraphCleanups.push(
          await renderGraph(graphContainer, currentSlug, { onClose: hideGlobalGraph }),
        )
      }
    }
  }

  async function shortcutHandler(e: HTMLElementEventMap["keydown"]) {
    if (e.key === "g" && (e.ctrlKey || e.metaKey) && !e.shiftKey) {
      e.preventDefault()
      const anyGlobalGraphOpen = containers.some((container) =>
        container.classList.contains("active"),
      )
      anyGlobalGraphOpen ? hideGlobalGraph() : renderGlobalGraph()
    }
  }

  const containerIcons = document.getElementsByClassName("global-graph-icon")
  Array.from(containerIcons).forEach((icon) => {
    icon.setAttribute("title", "Открыть карту связей (Ctrl+G)")
    icon.addEventListener("click", renderGlobalGraph)
    window.addCleanup(() => icon.removeEventListener("click", renderGlobalGraph))
  })

  document.addEventListener("keydown", shortcutHandler)
  window.addCleanup(() => {
    document.removeEventListener("keydown", shortcutHandler)
    cleanupLocalGraphs()
    cleanupGlobalGraphs()
  })
})
