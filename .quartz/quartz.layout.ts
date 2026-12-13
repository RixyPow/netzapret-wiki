import { PageLayout, SharedLayout } from "./quartz/cfg"
import * as Component from "./quartz/components"
import DownloadButton from "./quartz/components/DownloadButton"

export const sharedPageComponents: SharedLayout = {
  head: Component.Head(),
  header: [],
  afterBody: [],
  footer: Component.Footer({
    links: {
      "Скачать NetZapret":
        "https://github.com/RixyPow/netzapret/releases/download/installer-v1.0.0/NetZapret-Setup.exe",
      GitHub: "https://github.com/RixyPow/netzapret",
      "Telegram @netzapret23": "https://t.me/netzapret23",
      "Исходники вики": "https://github.com/RixyPow/netzapret-wiki",
      Поддержать: "https://t.me/tribute/app?startapp=g6vq",
    },
  }),
}

export const defaultContentPageLayout: PageLayout = {
  beforeBody: [
    Component.ConditionalRender({
      component: Component.Breadcrumbs({
        rootName: "Главная",
      }),
      condition: (page) => page.fileData.slug !== "index",
    }),
    Component.Flex({
      direction: "row",
      wrap: "wrap",
      gap: "0.75rem",
      components: [
        { Component: Component.ArticleTitle(), grow: true, align: "center" },
        { Component: DownloadButton(), shrink: false, align: "center" },
      ],
    }),
    Component.ConditionalRender({
      component: Component.ContentMeta(),
      condition: (page) => page.fileData.slug !== "index",
    }),
    Component.ConditionalRender({
      component: Component.TagList(),
      condition: (page) => page.fileData.slug !== "index",
    }),
  ],
  left: [
    Component.PageTitle(),
    Component.MobileOnly(Component.Spacer()),
    Component.Flex({
      gap: "0.5rem",
      components: [
        {
          Component: Component.Search(),
          grow: true,
        },
        { Component: Component.Darkmode() },
        { Component: Component.ReaderMode() },
      ],
    }),
    Component.Explorer({
      title: "Статьи",
      folderDefaultState: "open",
    }),
  ],
  right: [
    Component.Graph({
      localGraph: {
        drag: true,
        zoom: true,
        depth: 1,
        scale: 1.0,
        repelForce: 1.25,
        centerForce: 0.24,
        linkDistance: 78,
        fontSize: 0.72,
        opacityScale: 1.5,
        showTags: false,
        focusOnHover: true,
        enableRadial: false,
      },
      globalGraph: {
        drag: true,
        zoom: true,
        depth: -1,
        scale: 1.0,
        repelForce: 1.8,
        centerForce: 0.2,
        linkDistance: 140,
        fontSize: 0.88,
        opacityScale: 1.5,
        showTags: false,
        focusOnHover: true,
        enableRadial: false,
      },
    }),
    Component.DesktopOnly(Component.TableOfContents()),
    Component.Backlinks(),
  ],
}

export const defaultListPageLayout: PageLayout = {
  beforeBody: [
    Component.Breadcrumbs({ rootName: "Главная" }),
    Component.ArticleTitle(),
    Component.ContentMeta(),
  ],
  left: [
    Component.PageTitle(),
    Component.MobileOnly(Component.Spacer()),
    Component.Flex({
      gap: "0.5rem",
      components: [
        {
          Component: Component.Search(),
          grow: true,
        },
        { Component: Component.Darkmode() },
      ],
    }),
    Component.Explorer({
      title: "Статьи",
      folderDefaultState: "open",
    }),
  ],
  right: [],
}
