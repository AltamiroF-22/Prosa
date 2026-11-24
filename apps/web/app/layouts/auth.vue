<template>
  <div class="auth">
    <div class="box">
      <div class="brand">
        <ProsaMark />
        <span>prosa</span>
      </div>
      <slot />
    </div>
  </div>
</template>

<style scoped>
.auth { min-height: 100vh; display: grid; place-items: center; padding: 32px 16px; }
.box { width: 100%; max-width: 380px; }
.brand {
  display: flex; align-items: center; gap: 9px; font-size: 1.0625rem; font-weight: 600;
  letter-spacing: -.03em; margin-bottom: 28px;
}
</style>
