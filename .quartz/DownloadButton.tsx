import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "./types"
import { classNames } from "../util/lang"
import { joinSegments, pathToRoot } from "../util/path"

/**
 * Кнопка скачивания исходника текущей статьи (.md) или полного архива вики (.zip) на главной.
 * Атрибут data-router-ignore отключает перехват клика SPA-роутером Quartz, чтобы браузер
 * сразу запускал нативную загрузку файла с нужным именем.
 */
export default (() => {
  const DownloadButton: QuartzComponent = ({ fileData, displayClass }: QuartzComponentProps) => {
    const slug = fileData.slug
    if (!slug || slug.startsWith("tags/") || (slug !== "index" && slug.endsWith("/index"))) {
      return null
    }

    const isIndex = slug === "index"
    const baseDir = pathToRoot(slug)

    let href: string
    let downloadName: string
    let label: string
    let badge: string
    let tooltip: string

    if (isIndex) {
      href = joinSegments(baseDir, "static", "netzapret-wiki.zip")
      downloadName = "netzapret-wiki.zip"
      label = "Скачать архив вики"
      badge = ".zip"
      tooltip = "Скачать все статьи вики одним архивом .zip (для чтения офлайн и Obsidian)"
    } else {
      const encodedSlug = slug.split("/").map(encodeURIComponent).join("/")
      href = joinSegments(baseDir, "static", "raw", `${encodedSlug}.md`)
      const relPath = fileData.relativePath ?? `${slug}.md`
      downloadName = relPath.split("/").pop() ?? `${slug}.md`
      const title = fileData.frontmatter?.title ?? downloadName
      label = "Скачать страницу"
      badge = ".md"
      tooltip = `Скачать статью «${title}» в формате Markdown (.md)`
    }

    return (
      <div class={classNames(displayClass, "nz-download-wrap")}>
        <a
          class="nz-download-btn"
          href={href}
          download={downloadName}
          title={tooltip}
          data-router-ignore="true"
          data-no-popover="true"
        >
          <svg
            class="nz-ico"
            viewBox="0 0 16 16"
            width="14"
            height="14"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M8 2.5v7.5" />
            <path d="M4.75 7.25L8 10.5l3.25-3.25" />
            <path d="M2.5 12.75h11" />
          </svg>
          <span>{label}</span>
          <span class="nz-download-ext">{badge}</span>
        </a>
      </div>
    )
  }

  return DownloadButton
}) satisfies QuartzComponentConstructor
