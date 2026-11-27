<script setup lang="ts">
import { posts } from '@/blog/posts';
</script>

<template>
  <div class="page" lang="en">
    <div class="text-container">
      <h1 class="text font-extrabold sm:text-5xl text-3xl">Blog</h1>
      <p class="text font-medium sm:text-base text-sm max-w-[30rem]">
        How p2pix works, what it trusts and what comes next, written down in the
        open.
      </p>
    </div>
    <div class="glass">
      <article v-for="post in posts" :key="post.slug" class="card">
        <div class="flex items-center gap-2">
          <span class="tag">{{ post.tag }}</span>
          <span class="text-sm text-gray-500">{{ post.date }}</span>
        </div>
        <h2>
          <RouterLink :to="`/blog/${post.slug}`" class="title">
            {{ post.title }}
          </RouterLink>
        </h2>
        <p class="sm:text-base text-sm text-gray-600">{{ post.summary }}</p>
        <div class="byline">
          <span>{{ post.authors }}</span>
          <span class="whitespace-nowrap">{{ post.minutes }} min read</span>
        </div>
      </article>
    </div>
  </div>
</template>

<style scoped>
@reference "tailwindcss";
.page {
  @apply flex flex-col items-center w-full mt-8 sm:mt-16 px-4;
}

.text-container {
  @apply flex flex-col items-center gap-4 mb-8 sm:mb-10;
}

.text {
  @apply text-white text-center;
}

.glass {
  @apply flex flex-col gap-4 w-full max-w-[760px] p-4 sm:px-8 sm:py-6 rounded-lg border border-gray-500 backdrop-blur-md shadow-lg;
}

.card {
  @apply flex flex-col gap-4 p-5 sm:px-8 sm:py-7 rounded-lg bg-white;
}

.tag {
  @apply inline-flex items-center h-6 px-2 rounded bg-amber-100 font-mono text-[11px] font-semibold tracking-[1.2px] uppercase text-gray-900;
}

.title {
  @apply text-[22px] sm:text-[28px] leading-tight font-extrabold tracking-[-0.4px] text-gray-900 text-balance hover:bg-amber-100;
}

.byline {
  @apply flex justify-between gap-4 pt-3.5 border-t border-gray-200 text-xs sm:text-sm text-gray-500;
}
</style>
