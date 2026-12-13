import { QuartzConfig } from "./quartz/cfg"
import * as Plugin from "./quartz/plugins"

/**
 * Конфигурация веб-версии вики NetZapret (Quartz 4).
 * Палитра совпадает с встроенными темами NetZapret (themes/dark и themes/light).
 */
const config: QuartzConfig = {
  configuration: {
    pageTitle: "Вики NetZapret",
    pageTitleSuffix: " — Вики NetZapret",
    enableSPA: true,
    enablePopovers: true,
    analytics: null,
    locale: "ru-RU",
    baseUrl: "rixypow.github.io/netzapret-wiki",
    ignorePatterns: ["private", "templates", ".obsidian", ".quartz", ".github", "README.md"],
    defaultDateType: "modified",
    theme: {
      fontOrigin: "googleFonts",
      cdnCaching: true,
      typography: {
        header: "Manrope",
        body: "Manrope",
        code: "JetBrains Mono",
      },
      colors: {
        lightMode: {
          light: "#F6F8FA",
          lightgray: "#D0D7DE",
          gray: "#8C959F",
          darkgray: "#1F2328",
          dark: "#0D1117",
          secondary: "#1A7F37",
          tertiary: "#116329",
          highlight: "rgba(26, 127, 55, 0.12)",
          textHighlight: "#FFF23688",
        },
        darkMode: {
          light: "#0D1117",
          lightgray: "#30363D",
          gray: "#6E7681",
          darkgray: "#E6EDF3",
          dark: "#F0F6FC",
          secondary: "#3FB950",
          tertiary: "#2EA043",
          highlight: "rgba(63, 185, 80, 0.14)",
          textHighlight: "#D2992244",
        },
      },
    },
  },
  plugins: {
    transformers: [
      Plugin.FrontMatter(),
      Plugin.CreatedModifiedDate({
        priority: ["frontmatter", "git", "filesystem"],
      }),
      Plugin.SyntaxHighlighting({
        theme: {
          light: "github-light",
          dark: "github-dark",
        },
        keepBackground: false,
      }),
      Plugin.ObsidianFlavoredMarkdown({ enableInHtmlEmbed: false }),
      Plugin.GitHubFlavoredMarkdown(),
      Plugin.TableOfContents(),
      Plugin.CrawlLinks({ markdownLinkResolution: "shortest" }),
      Plugin.Description(),
      Plugin.Latex({ renderEngine: "katex" }),
    ],
    filters: [Plugin.RemoveDrafts()],
    emitters: [
      Plugin.AliasRedirects(),
      Plugin.ComponentResources(),
      Plugin.ContentPage(),
      Plugin.FolderPage(),
      Plugin.TagPage(),
      Plugin.ContentIndex({
        enableSiteMap: true,
        enableRSS: true,
      }),
      Plugin.Assets(),
      Plugin.Static(),
      Plugin.Favicon(),
      Plugin.NotFoundPage(),
    ],
  },
}

export default config
