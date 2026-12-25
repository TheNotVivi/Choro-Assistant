"use strict";

const languageSelect = document.querySelector("#language-select");
const languagePages = {
    en: "index.html",
    fa: "index_fa.html",
};

if (languageSelect instanceof HTMLSelectElement) {
    const currentLanguage = document.documentElement.lang.toLowerCase().startsWith("fa")
        ? "fa"
        : "en";

    languageSelect.value = currentLanguage;
    languageSelect.addEventListener("change", () => {
        const page = languagePages[languageSelect.value];

        if (page) {
            window.location.assign(page);
        }
    });
}
