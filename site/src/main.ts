import "./styles.css";
import {
  SITE_DICTIONARY,
  persistLang,
  resolveInitialLang,
  type I18nKey,
  type SiteLang,
} from "./i18n";
import {
  buildFallbackAssets,
  detectOS,
  fetchGitHubMetadata,
  type DetectedOS,
  type ReleaseAssets,
} from "./github";

declare const __APP_VERSION__: string;

type SiteTheme = "darcula" | "light";
type ShowcaseMode = "split" | "darcula" | "light" | "gif";

const THEME_STORAGE_KEY = "houxue_site_theme";

let currentLang: SiteLang = resolveInitialLang();
let currentTheme: SiteTheme = resolveInitialTheme();
let currentMode: ShowcaseMode = "split";
let splitPercent = 52;
const detectedOs: DetectedOS = detectOS();
let releaseData: ReleaseAssets = buildFallbackAssets(__APP_VERSION__);

function resolveInitialTheme(): SiteTheme {
  const attr = document.documentElement.dataset.theme;
  if (attr === "light" || attr === "darcula") return attr;
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "light" || saved === "darcula") return saved;
  } catch {
    // Ignore
  }
  return "darcula";
}

function t(key: I18nKey): string {
  return SITE_DICTIONARY[currentLang][key];
}

function applyTranslations(): void {
  document.documentElement.lang = currentLang === "zh" ? "zh-CN" : "en";
  document.title = t("meta.title");

  const metaDesc = document.querySelector('meta[name="description"]');
  if (metaDesc) {
    metaDesc.setAttribute("content", t("meta.description"));
  }

  document.querySelectorAll<HTMLElement>("[data-i18n]").forEach((el) => {
    const key = el.dataset.i18n as I18nKey | undefined;
    if (key && key in SITE_DICTIONARY[currentLang]) {
      el.textContent = t(key);
    }
  });

  document.querySelectorAll<HTMLElement>("[data-i18n-aria]").forEach((el) => {
    const key = el.dataset.i18nAria as I18nKey | undefined;
    if (key && key in SITE_DICTIONARY[currentLang]) {
      el.setAttribute("aria-label", t(key));
    }
  });

  updateHeroPrimaryCta();
}

function applyTheme(theme: SiteTheme): void {
  currentTheme = theme;
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore
  }

  const sunIcon = document.getElementById("theme-icon-sun");
  const moonIcon = document.getElementById("theme-icon-moon");
  if (sunIcon && moonIcon) {
    sunIcon.toggleAttribute("hidden", theme === "light");
    moonIcon.toggleAttribute("hidden", theme === "darcula");
  }
}

function osDisplayName(os: DetectedOS): string {
  if (os === "macos") return "macOS";
  if (os === "linux") return "Linux";
  return "Windows";
}

function osDownloadUrl(os: DetectedOS, data: ReleaseAssets): string {
  if (os === "macos") return data.macosDmg;
  if (os === "linux") return data.linuxAppImage;
  return data.windowsExe;
}

function updateHeroPrimaryCta(): void {
  const heroBtn = document.getElementById("hero-download-btn") as HTMLAnchorElement | null;
  const heroBtnLabel = document.getElementById("hero-download-label");
  if (!heroBtn || !heroBtnLabel) return;

  heroBtn.href = osDownloadUrl(detectedOs, releaseData);
  const labelPrefix = t("hero.ctaDownload");
  heroBtnLabel.textContent =
    currentLang === "zh"
      ? `${labelPrefix} ${osDisplayName(detectedOs)}`
      : `${labelPrefix} ${osDisplayName(detectedOs)}`;
}

function applyReleaseMetadata(data: ReleaseAssets): void {
  releaseData = data;

  const verText = `v${data.version}`;
  document.querySelectorAll<HTMLElement>("[data-version-badge]").forEach((el) => {
    el.textContent = verText;
  });

  const bindHref = (id: string, url: string) => {
    const el = document.getElementById(id) as HTMLAnchorElement | null;
    if (el) el.href = url;
  };
  bindHref("dl-windows", data.windowsExe);
  bindHref("dl-macos", data.macosDmg);
  bindHref("dl-linux-appimage", data.linuxAppImage);
  bindHref("dl-linux-deb", data.linuxDeb);

  document.querySelectorAll<HTMLElement>("[data-os-card]").forEach((card) => {
    card.classList.toggle("is-recommended", card.dataset.osCard === detectedOs);
  });

  updateHeroPrimaryCta();
}

function renderShowcaseMode(): void {
  const viewport = document.getElementById("compare-viewport");
  const splitLayers = document.getElementById("compare-split-layers");
  const gifEl = document.getElementById("compare-gif-img");
  const divider = document.getElementById("compare-divider");
  const badgeLeft = document.getElementById("compare-badge-left");
  const badgeRight = document.getElementById("compare-badge-right");

  if (!viewport || !splitLayers || !gifEl || !divider || !badgeLeft || !badgeRight) return;

  const isGif = currentMode === "gif";
  splitLayers.hidden = isGif;
  gifEl.hidden = !isGif;

  if (!isGif) {
    let pct = splitPercent;
    if (currentMode === "darcula") pct = 98;
    if (currentMode === "light") pct = 2;

    viewport.style.setProperty("--split", `${pct}%`);
    divider.style.display = currentMode === "split" ? "block" : "none";
    divider.setAttribute("aria-valuenow", String(Math.round(pct)));
    badgeLeft.style.opacity = pct > 18 ? "1" : "0";
    badgeRight.style.opacity = pct < 82 ? "1" : "0";
  }

  document.querySelectorAll<HTMLButtonElement>("[data-showcase-mode]").forEach((btn) => {
    const active = btn.dataset.showcaseMode === currentMode;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", String(active));
  });
}

function setupShowcaseInteractions(): void {
  const viewport = document.getElementById("compare-viewport");
  const divider = document.getElementById("compare-divider");
  if (!viewport || !divider) return;

  document.querySelectorAll<HTMLButtonElement>("[data-showcase-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const mode = btn.dataset.showcaseMode as ShowcaseMode | undefined;
      if (!mode) return;
      currentMode = mode;
      renderShowcaseMode();
    });
  });

  const updateFromClientX = (clientX: number) => {
    const rect = viewport.getBoundingClientRect();
    if (rect.width <= 0) return;
    const raw = ((clientX - rect.left) / rect.width) * 100;
    splitPercent = Math.max(8, Math.min(92, raw));
    if (currentMode !== "split") {
      currentMode = "split";
    }
    renderShowcaseMode();
  };

  let dragging = false;

  viewport.addEventListener("pointerdown", (e) => {
    if (currentMode === "gif") return;
    dragging = true;
    viewport.setPointerCapture(e.pointerId);
    updateFromClientX(e.clientX);
  });

  viewport.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    updateFromClientX(e.clientX);
  });

  const stopDrag = () => {
    dragging = false;
  };
  viewport.addEventListener("pointerup", stopDrag);
  viewport.addEventListener("pointercancel", stopDrag);

  divider.addEventListener("keydown", (e) => {
    if (currentMode !== "split") return;
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      splitPercent = Math.max(8, splitPercent - 5);
      renderShowcaseMode();
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      splitPercent = Math.min(92, splitPercent + 5);
      renderShowcaseMode();
    }
  });

  renderShowcaseMode();
}

function setupAiWorkflowTabs(): void {
  const tabs = document.querySelectorAll<HTMLButtonElement>("[data-ai-tab]");
  const panes = document.querySelectorAll<HTMLElement>("[data-ai-pane]");

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const target = tab.dataset.aiTab;
      if (!target) return;
      tabs.forEach((btn) => {
        const active = btn.dataset.aiTab === target;
        btn.classList.toggle("active", active);
        btn.setAttribute("aria-selected", String(active));
      });
      panes.forEach((pane) => {
        pane.hidden = pane.dataset.aiPane !== target;
      });
    });
  });

  const slider = document.getElementById("mini-img-range") as HTMLInputElement | null;
  const stage = document.getElementById("mini-img-stage");
  if (slider && stage) {
    const sync = () => stage.style.setProperty("--mini-split", `${slider.value}%`);
    slider.addEventListener("input", sync);
    sync();
  }
}

function setupHeaderControls(): void {
  const toggleTheme = () => {
    applyTheme(currentTheme === "darcula" ? "light" : "darcula");
  };

  const toggleLang = () => {
    currentLang = currentLang === "en" ? "zh" : "en";
    persistLang(currentLang);
    applyTranslations();
  };

  document.querySelectorAll("[data-action='toggle-theme']").forEach((el) => {
    el.addEventListener("click", toggleTheme);
  });

  document.querySelectorAll("[data-action='toggle-lang']").forEach((el) => {
    el.addEventListener("click", toggleLang);
  });

  const menuBtn = document.getElementById("mobile-menu-btn");
  const drawer = document.getElementById("mobile-drawer");
  if (menuBtn && drawer) {
    menuBtn.addEventListener("click", () => {
      const open = !drawer.classList.contains("open");
      drawer.classList.toggle("open", open);
      menuBtn.setAttribute("aria-expanded", String(open));
    });
    drawer.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", () => {
        drawer.classList.remove("open");
        menuBtn.setAttribute("aria-expanded", "false");
      });
    });
  }
}

function bootstrap(): void {
  applyTheme(currentTheme);
  applyTranslations();
  applyReleaseMetadata(releaseData);
  setupHeaderControls();
  setupShowcaseInteractions();
  setupAiWorkflowTabs();

  void fetchGitHubMetadata(__APP_VERSION__).then((meta) => {
    applyReleaseMetadata(meta);
  });
}

bootstrap();
