<script setup lang="ts">
import { useOtherLanguage } from "./docs-text";

const other = useOtherLanguage();
</script>

<template>
  <a
    class="pantry-language-link"
    :href="other.link"
    :hreflang="other.language"
    :lang="other.language"
  >
    {{ other.name }}
  </a>
</template>

<style scoped>
.pantry-language-link {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  border: 1px solid var(--vp-c-border);
  border-radius: 8px;
  height: 32px;
  padding: 0 10px;
  color: var(--vp-c-text-2);
  font-size: 13px;
  font-weight: 500;
  text-decoration: none;
  white-space: nowrap;
  transition:
    color 0.25s,
    border-color 0.25s;
}

.pantry-language-link:hover {
  border-color: var(--vp-c-brand-1);
  color: var(--vp-c-brand-1);
}
</style>
