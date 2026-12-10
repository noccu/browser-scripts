// ==UserScript==
// @name          Youtube thumb links
// @namespace     yt_fuckery
// @match         https://www.youtube.com/*
// @grant         GM.getValue
// @grant         GM.setValue
// @grant         GM.registerMenuCommand
// @version       3.1
// @author        noccu
// @description   Add thumbnail links to videos. Check the … menu.
// ==/UserScript==

var USE_WEBP = GM.getValue("use_webp", true)

function swapLinkMode() {
    USE_WEBP = !USE_WEBP
    GM.setValue("use_webp", USE_WEBP)
    setupMenu()
}

function setupMenu() {
    GM.registerMenuCommand(
        USE_WEBP ? "Use JPG (Current: WebP)" : "Use WebP (Current: JPG)",
        swapLinkMode,
        {id: "img_mode"}
    )
}

async function DomExist(selector) {
    return new Promise((r, x) => {
        const check = setInterval(
            () => {
                const el = document.querySelector(selector)
                if (el) {
                    clearInterval(check)
                    r(el)
                }
            },
            250
        )
        setTimeout(() => clearInterval(check), 5000)
    })
}

/** @param {string} url */
function generateThumbnailUrls(url) {
    const vidId = getVidIdFromUrl(url)
    if (!vidId) return
    const dir = USE_WEBP ? "vi_webp" : "vi"
    const ext = USE_WEBP ? "webp" : "jpg"
    return {
        // Default, highest res/quality.
        "Maxres": `https://i.ytimg.com/${dir}/${vidId}/maxresdefault.${ext}`,
        // Old default. Some vids lack the new one.
        "HQ720": `https://i.ytimg.com/${dir}/${vidId}/hq720.${ext}`,
        // Original aspect ratio, availability varies. Useful for vertical videos in particular.
        "Original": `https://i.ytimg.com/${dir}/${vidId}/oardefault.${ext}`,
        // Auto-generated frames. Availability questionable. Might only work for shorts.
        "Frame 1": `https://i.ytimg.com/${dir}/${vidId}/oar1.${ext}`,
        "Frame 2": `https://i.ytimg.com/${dir}/${vidId}/oar2.${ext}`,
        "Frame 3": `https://i.ytimg.com/${dir}/${vidId}/oar3.${ext}`,
    }
}

/** @param {string} url */
function getVidIdFromUrl(url) {
    // Shortened links (youtu.be) redirect.
    const m = url.match(/v=([\d\w\-]+)|shorts\/([\d\w\-]+)(?:\?|$)/i)
    return m[1] || m[2]
}

class ThumbLink {
    /** @type {HTMLElement} */
    btn
    anchor
    #delayAnchor = false
    static markerClass = "thumb-prev"
    static current = []

    constructor(btnType, btnClass, anchorClass, delayAnchor = false) {
        this.btn = document.createElement(btnType)
        this.btn.className = `${ThumbLink.markerClass} ${btnClass}`
        this.anchor = document.createElement("a")
        this.anchor.className = anchorClass
        // this.anchor.textContent = "Thumbnail "
        this.#delayAnchor = delayAnchor
        if (!delayAnchor) {
            this.addAnchor()
        }
    }
    addAnchor() {
        this.btn.append(this.anchor)
    }

    /**
     * @param {HTMLElement} el
     * @param {string} mode
    */
    addTo(el, mode) {
        if (mode == "before") {
            el.before(this.btn)
        }
        else if (mode == "append") {
            el.append(this.btn)
        }
        if (this.#delayAnchor) {
            this.addAnchor()
        }
        ThumbLink.current.push(this)
    }

    setHref(name, href, downloadName) {
        this.anchor.textContent = `Thumbnail ${name}`
        this.anchor.href = href
        if (downloadName) {
            downloadName = downloadName.replace(/[<>:\"/\\|?*]/, "_")
            this.anchor.download = `${downloadName}.${USE_WEBP ? "webp" : "jpg"}`
        }
    }

    static exists() {
        return document.querySelector(`.${ThumbLink.markerClass}`)
    }
}

// Small thumbnails in a list/feed.
class PreviewLink extends ThumbLink {
    constructor() {
        super(
            "yt-list-item-view-model",
            "ytListItemViewModelHost ytListItemViewModelContainer",
            "ytListItemViewModelTitle",
            true
        )
    }
}

// Main video.
class MainLink extends ThumbLink {
    static btnType = "ytd-menu-service-item-renderer"
    static btnClassName = "style-scope ytd-menu-popup-renderer"

    addAnchor() {
        this.btn.querySelector("tp-yt-paper-item").append(this.anchor)
    }

    constructor() {
        // Must initialize internal structure first, append link on user interaction.
        super(
            "ytd-menu-service-item-renderer",
            "style-scope ytd-menu-popup-renderer",
            undefined,
            true
        )
        this.anchor.style.color = "inherit"
    }
}

/**
 * Try to add a thumb link to feed menus.
 * @param {HTMLDivElement} root_ele
*/
async function updatePreviewUrl(root_ele, isShort) {
    if (isShort) {
        await DomExist("yt-list-view-model.ytListViewModelHost")
    }
    const thumb = root_ele.querySelector(isShort ? "a.shortsLockupViewModelHostEndpoint" : "a.ytLockupViewModelContentImage")
    const title = root_ele.querySelector("a.ytLockupMetadataViewModelTitle span.ytAttributedStringHost[title]")
    const channel = root_ele.querySelector(".ytLockupMetadataViewModelMetadata span.ytAttributedStringHost[role]")
    const dlName = channel && title ? `${channel.textContent} - ${title.textContent.slice(0, 30)}` : undefined
    const urls = generateThumbnailUrls(thumb.href)
    if (!urls) return
    const existingLinks = ThumbLink.current.filter(x => x instanceof PreviewLink)
    let i = 0
    for (const [name, href] of Object.entries(urls)) {
        if (existingLinks.length > 0) {
            existingLinks[i].setHref(name, href, dlName)
            i++
        }
        else {
            const thumbLink = new PreviewLink()
            thumbLink.setHref(name, href, dlName)
            if (isShort) {
                thumbLink.addTo(document.querySelector("yt-list-view-model.ytListViewModelHost"), "append")
            }
            else {
                thumbLink.addTo(document.querySelector("yt-download-list-item-view-model"), "before")
            }
        }
    }
}

// Try to add a thumb link to the current video's menu.
async function updateMainVidUrl() {
    if (location.pathname != "/watch") return

    // Because we use capture phase click event. Site recreate the menu each click.
    await DomExist("tp-yt-iron-dropdown:not([aria-hidden])")
    const urls = generateThumbnailUrls(location.href)
    if (!urls) return
    const existingLinks = ThumbLink.current.filter(x => x instanceof MainLink)
    let i = 0, thumbLink
    // These get deleted every time at menu destroy.
    for (const [name, href] of Object.entries(urls)) {
        // First time only.
        if (existingLinks.length == 0) {
            thumbLink = new MainLink()
        }
        else {
            thumbLink = existingLinks[i]
            i++
        }
        const channel = document.querySelector("ytd-channel-name #text")
        const title = document.querySelector("#title.ytd-watch-metadata yt-formatted-string")
        const dlName = channel && title ? `${channel.textContent} - ${title.textContent.slice(0, 30)}` : undefined
        thumbLink.setHref(name, href, dlName)
        thumbLink.addTo(document.querySelector("tp-yt-paper-listbox#items"), "append")
    }
    if (existingLinks.length == 0) {
        const container = document.querySelector("ytd-menu-popup-renderer")
        container.style.maxHeight = container.style.maxWidth = ""
    }
}

/** @param {Event} e */
function tryAddButtons(e) {
    if (e.target.tagName != "DIV" || !e.target.className.endsWith("Fill")) {
        return
    }
    const previewRoot = e.target.closest("yt-lockup-view-model, ytm-shorts-lockup-view-model")
    if (previewRoot) {
        updatePreviewUrl(previewRoot, previewRoot.tagName.startsWith("YTM-SHORTS"))
    }
    else {
        updateMainVidUrl()
    }
}

setupMenu()
document.body.addEventListener("click", tryAddButtons, {passive: true, capture: true})
