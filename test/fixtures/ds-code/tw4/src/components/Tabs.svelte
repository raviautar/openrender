<script lang="ts">
  let { items, active = 0 }: { items: string[]; active?: number } = $props();
</script>
{#each items as item}<b>{item}</b>{/each}
