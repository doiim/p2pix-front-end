<script setup lang="ts">
import { computed } from 'vue';
import { posts, renderPost } from '@/blog/posts';

const props = defineProps<{ slug: string }>();
const post = computed(() => {
  const found = posts.find((item) => item.slug === props.slug);
  return found && { ...found, html: renderPost(found.markdown) };
});
</script>

<template>
  <div class="page" lang="en">
    <div class="glass">
      <article class="column">
        <RouterLink to="/blog" class="back">← All posts</RouterLink>
        <template v-if="post">
          <div class="flex flex-wrap gap-2">
            <span class="tag bg-amber-100 text-gray-900">{{ post.tag }}</span>
            <span class="tag bg-gray-100 text-gray-600">
              {{ post.minutes }} min read
            </span>
          </div>
          <h1 class="title">{{ post.title }}</h1>
          <div>
            <p class="sm:text-base font-medium text-gray-600">
              {{ post.authors }}
            </p>
            <p class="text-sm text-gray-500">{{ post.date }}</p>
          </div>
          <div class="h-0.5 bg-amber-400"></div>
          <div class="prose" v-html="post.html"></div>
        </template>
        <p v-else class="text-gray-600">Post not found.</p>
      </article>
    </div>
  </div>
</template>

<style scoped>
@reference "tailwindcss";
.page {
  @apply flex flex-col items-center mt-8 sm:mt-10;
}

.glass {
  @apply w-full max-w-4xl p-3 sm:p-6 rounded-lg border border-gray-500 backdrop-blur-md shadow-lg;
}

.column {
  @apply flex flex-col gap-5 px-[18px] pt-6 pb-10 sm:px-14 sm:pt-11 sm:pb-14 rounded-lg bg-white text-gray-900;
}

.back {
  @apply self-start font-semibold text-gray-900 hover:bg-transparent hover:underline;
}

.tag {
  @apply inline-flex items-center h-6 px-2 rounded font-mono text-[11px] font-semibold tracking-[1.2px] uppercase;
}

.title {
  @apply text-[28px] sm:text-[40px] leading-[1.12] font-extrabold tracking-[-0.5px] text-balance;
}

.prose {
  @apply flex flex-col gap-5 sm:gap-[22px] sm:text-[17px] leading-relaxed;
}

.prose :deep(h2) {
  @apply mt-4 text-[21px] sm:text-2xl font-bold tracking-[-0.2px] text-balance;
}

.prose :deep(h3) {
  @apply mt-2 text-lg sm:text-xl font-bold;
}

.prose :deep(a) {
  @apply text-gray-900 underline decoration-amber-400 decoration-2 underline-offset-[3px] hover:bg-amber-100;
}

/* Phones bleed a figure into the column padding: whole, at the largest size that fits. */
.prose :deep(.figure) {
  @apply block -mx-[18px] sm:mx-0;
}

.prose :deep(.figure svg) {
  @apply w-full h-auto;
}

/* base.css resets font-weight on every element, which beats SVG presentation attributes. */
.prose :deep(.figure [font-weight='600']),
.prose :deep(.figure [font-weight='600'] *) {
  @apply font-semibold;
}

/* Formulas and tables fit a phone too: smaller type there, formulas use the card's full width. */
.prose :deep(math) {
  @apply -mx-[18px] sm:mx-0 px-2 sm:px-4 py-5 rounded-lg bg-gray-100 text-[3.4vw] sm:text-xl overflow-x-auto;
}

.prose :deep(table) {
  @apply block overflow-x-auto text-xs sm:text-sm;
}

.prose :deep(th) {
  @apply py-2.5 pr-2 sm:pr-3 text-left align-bottom font-semibold border-b-2 border-amber-400 [overflow-wrap:anywhere] sm:[overflow-wrap:normal];
}

.prose :deep(td) {
  @apply py-2.5 pr-2 sm:pr-3 align-top border-b border-gray-200 [overflow-wrap:anywhere] sm:[overflow-wrap:normal];
}

.prose :deep(ol) {
  @apply list-decimal pl-6 space-y-2;
}
</style>
