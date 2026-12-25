<script setup lang="ts">
import { computed } from "vue";
import { docsHome, shopPageLink } from "../navigation";
import { useDocsText } from "./docs-text";

const year = new Date().getFullYear();
const { language, text } = useDocsText();

const groups = computed(() => [
  {
    title: "Kiji Pantry",
    links: [
      shopPageLink("/pantry/get-started", language.value),
      shopPageLink("/pantry/how-it-works", language.value),
      shopPageLink("/pantry/sous-chef", language.value),
    ],
  },
  {
    title: "Kiji Gantry",
    links: [
      shopPageLink("/gantry/how-it-works", language.value),
      shopPageLink("/gantry/devices", language.value),
      shopPageLink("/gantry/simulator", language.value),
    ],
  },
  {
    title: "Kiji",
    links: [
      { text: "kiji.sh", link: text.value.companySite },
      { text: text.value.openPantry, link: "https://pantry.kiji.sh/" },
      { text: text.value.architecture, link: "/concepts/architecture" },
    ],
  },
]);
</script>

<template>
  <footer class="pantry-docs-footer" :aria-label="text.footer">
    <div class="pantry-docs-footer__inner">
      <div class="pantry-docs-footer__brand">
        <a
          class="pantry-docs-footer__brand-link"
          :href="docsHome(language)"
          :aria-label="text.home"
        >
          <img
            class="pantry-docs-footer__mark pantry-docs-footer__mark--light"
            src="/brand/kiji-mark.svg"
            alt=""
            aria-hidden="true"
          />
          <img
            class="pantry-docs-footer__mark pantry-docs-footer__mark--dark"
            src="/brand/kiji-mark-on-dark.svg"
            alt=""
            aria-hidden="true"
          />
          <span>Kiji</span>
        </a>
        <p class="pantry-docs-footer__legal">
          © {{ year }} Purin Heavy Industries
        </p>
      </div>

      <nav
        class="pantry-docs-footer__links"
        :aria-label="text.footerNavigation"
      >
        <div
          v-for="group in groups"
          :key="group.title"
          class="pantry-docs-footer__group"
        >
          <h2>{{ group.title }}</h2>
          <a v-for="page in group.links" :key="page.link" :href="page.link">
            {{ page.text }}
          </a>
        </div>
      </nav>
    </div>
  </footer>
</template>
