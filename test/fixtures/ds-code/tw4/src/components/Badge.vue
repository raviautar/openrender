<script setup lang="ts">
/** The badge's props. */
interface Props { label: string; tone?: 'calm' | 'loud'; count?: number }
const props = withDefaults(defineProps<Props>(), { tone: 'calm', count: 0 })
</script>

<template><span :class="tone">{{ label }}</span></template>
