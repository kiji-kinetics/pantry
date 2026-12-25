<script setup lang="ts">
const year = new Date().getFullYear();
</script>

<template>
  <footer class="pantry-docs-footer" aria-label="Site footer">
    <div class="pantry-docs-footer__inner">
      <div class="pantry-docs-footer__brand">
        <a
          class="pantry-docs-footer__brand-link"
          href="/"
          aria-label="Kiji documentation home"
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

      <nav class="pantry-docs-footer__links" aria-label="Footer navigation">
        <div class="pantry-docs-footer__group">
          <h2>Kiji Pantry</h2>
          <a href="/pantry/get-started">Set up your shop</a>
          <a href="/pantry/how-it-works">How Pantry works</a>
          <a href="/pantry/sous-chef">Sous Chef</a>
        </div>
        <div class="pantry-docs-footer__group">
          <h2>Kiji Gantry</h2>
          <a href="/gantry/how-it-works">How Gantry works</a>
          <a href="/gantry/devices">Devices</a>
          <a href="/gantry/simulator">Simulator</a>
        </div>
        <div class="pantry-docs-footer__group">
          <h2>Kiji</h2>
          <a href="https://kiji.sh/">kiji.sh</a>
          <a href="https://pantry.kiji.sh/">Open Pantry</a>
          <a href="/concepts/architecture">Architecture</a>
        </div>
      </nav>
    </div>
  </footer>
</template>
