<script setup lang="ts">
import { computed, ref } from 'vue';
import { useEventListener, useMediaQuery } from '@vueuse/core';
import { posts, renderPost, sections } from '@/blog/posts';
import ChevronDown from '@/assets/chevronDown.svg';
import DownloadIcon from '@/assets/download.svg';

const props = defineProps<{ slug: string }>();
const post = computed(() => {
  const found = posts.find((item) => item.slug === props.slug);
  return (
    found && {
      ...found,
      html: renderPost(found.markdown),
      sections: sections(found.markdown),
    }
  );
});

// The section list opens beside the text on wide screens; elsewhere it starts as a closed bar.
const wide = useMediaQuery('(min-width: 64rem)');
const open = ref(wide.value);
const current = ref('');

// The app remounts the page on any URL change, a hash included, so the list scrolls instead of linking.
const goTo = (id: string) => {
  document.getElementById(id)?.scrollIntoView();
  if (!wide.value) open.value = false;
};

useEventListener(
  'scroll',
  () => {
    current.value =
      [...document.querySelectorAll('.prose h2')]
        .filter((heading) => heading.getBoundingClientRect().top < 120)
        .at(-1)?.id ?? '';
  },
  { passive: true },
);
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
          <div class="relative lg:flex lg:items-start lg:gap-14">
            <div
              v-if="!open"
              class="hidden lg:block absolute -left-14 inset-y-0"
            >
              <div class="sticky top-6 flex flex-col gap-2">
                <button
                  type="button"
                  class="tab flex-col gap-2.5 pt-3 pb-3.5"
                  aria-label="On this page"
                  aria-expanded="false"
                  @click="open = true"
                >
                  <ChevronDown class="size-3.5 -rotate-90" />
                  <span class="label rotate-180 [writing-mode:vertical-rl]">
                    On this page
                  </span>
                </button>
                <a
                  :href="`/${post.pdf}`"
                  download
                  class="tab h-9"
                  aria-label="Download PDF"
                  title="Download PDF"
                >
                  <DownloadIcon />
                </a>
              </div>
            </div>
            <nav
              aria-label="On this page"
              class="toc flex flex-col gap-3"
              :class="{ 'lg:hidden': !open }"
            >
              <div class="flex gap-2 lg:hidden">
                <button
                  type="button"
                  class="bar"
                  :aria-expanded="open"
                  @click="open = !open"
                >
                  <span class="font-semibold">
                    On this page
                    <span class="text-gray-500">
                      · {{ post.sections.length }} sections
                    </span>
                  </span>
                  <ChevronDown :class="{ 'rotate-180': open }" />
                </button>
                <a
                  :href="`/${post.pdf}`"
                  download
                  class="square"
                  aria-label="Download PDF"
                >
                  <DownloadIcon class="size-4" />PDF
                </a>
              </div>
              <template v-if="open">
                <button
                  type="button"
                  class="label hidden lg:flex justify-between items-center"
                  aria-expanded="true"
                  @click="open = false"
                >
                  On this page
                  <ChevronDown class="size-3.5 rotate-90" />
                </button>
                <ol class="list">
                  <li v-for="section in post.sections" :key="section.id">
                    <a
                      :href="`#${section.id}`"
                      :aria-current="
                        section.id === (current || post.sections[0]?.id) ||
                        undefined
                      "
                      @click.prevent="goTo(section.id)"
                    >
                      <span class="w-[22px] shrink-0 text-gray-500">
                        {{ section.number }}
                      </span>
                      {{ section.title }}
                    </a>
                  </li>
                </ol>
                <a :href="`/${post.pdf}`" download class="pdf">
                  <span class="w-[22px] shrink-0"><DownloadIcon /></span>
                  Download PDF
                </a>
              </template>
            </nav>
            <div class="prose" v-html="post.html"></div>
          </div>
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
  @apply w-full max-w-[1120px] p-3 sm:p-6 rounded-lg border border-gray-500 backdrop-blur-md shadow-lg;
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

/* Phones: a sticky bar above the text that opens the list; wide screens: a sticky column beside it. */
.toc {
  @apply sticky top-0 z-10 -mx-[18px] mb-3 px-[18px] py-2 sm:-mx-14 sm:px-14 bg-white lg:top-6 lg:w-[200px] lg:shrink-0 lg:max-h-[calc(100vh-3rem)] lg:overflow-y-auto lg:m-0 lg:p-0;
}

.label {
  @apply font-mono text-[11px] font-semibold tracking-[1.4px] uppercase text-gray-500;
}

.bar {
  @apply flex flex-1 items-center justify-between gap-3 min-w-0 px-3.5 py-3 rounded-lg border border-gray-200 bg-gray-100 text-sm text-left text-gray-900;
}

.square {
  @apply flex flex-col items-center justify-center gap-0.5 w-[52px] shrink-0 rounded-lg border border-gray-200 bg-gray-100 font-mono text-[10px] leading-3 font-semibold tracking-[0.6px] text-gray-600 hover:bg-gray-200 hover:text-gray-900;
}

.tab {
  @apply flex items-center justify-center w-8 rounded-r-lg border border-l-0 border-gray-200 bg-gray-100 text-gray-600 hover:bg-gray-200 hover:text-gray-900;
}

.list {
  @apply flex flex-col gap-1 lg:gap-[9px] max-lg:max-h-[60vh] max-lg:overflow-y-auto;
}

.list a {
  @apply flex items-baseline py-1 lg:py-0 text-sm lg:text-[13px] leading-[1.45] text-gray-600 hover:bg-transparent hover:text-gray-900;
}

.list a[aria-current] {
  @apply font-bold text-gray-900;
}

.pdf {
  @apply hidden lg:flex items-center mt-1 pt-3 border-t border-gray-200 text-[13px] leading-[1.45] font-medium text-gray-600 hover:bg-transparent hover:text-gray-900;
}

.prose {
  @apply flex flex-col gap-5 sm:gap-[22px] min-w-0 lg:flex-1 sm:text-[17px] leading-relaxed;
}

.prose :deep(h2) {
  @apply flex items-start gap-3 mt-10 sm:mt-14 scroll-mt-20 lg:scroll-mt-6 text-2xl sm:text-[30px] leading-[1.2] font-bold tracking-[-0.02em] text-balance;
}

.prose :deep(h2 .num) {
  @apply shrink-0 grid place-items-center size-[1.6em] rounded-lg bg-gray-900 text-white text-[0.72em] font-bold;
}

.prose :deep(h3) {
  @apply mt-2 text-lg sm:text-xl font-bold;
}

.prose :deep(a) {
  @apply text-gray-900 underline decoration-amber-400 decoration-2 underline-offset-[3px] hover:bg-amber-100;
}

/* The fast read, one grey card per figure: headline, drawing and the caption under them, an amber
   line beside the headline and the caption. Phones bleed the card into the column padding, so the
   drawing gets the largest size that fits. */
.prose :deep(.figure) {
  @apply block -mx-[18px] sm:mx-0 px-[18px] sm:px-6 pt-5 sm:pt-6 pb-3 bg-gray-100 sm:rounded-t-2xl;
}

.prose :deep(.figure-title) {
  @apply block mb-3 pl-4 border-l-4 border-amber-400 text-lg sm:text-[22px] leading-snug font-semibold text-gray-900 text-balance;
}

.prose :deep(.caption) {
  @apply -mx-[18px] sm:mx-0 -mt-5 sm:-mt-[22px] px-[18px] sm:px-6 pt-3 pb-5 sm:pb-6 bg-gray-100 sm:rounded-b-2xl text-[17px] sm:text-[19px] leading-snug;
}

.prose :deep(.caption strong) {
  @apply block pl-4 border-l-4 border-amber-400 font-medium;
}

.prose :deep(.caption em) {
  @apply not-italic font-bold;
}

.prose :deep(.figure svg) {
  @apply w-full h-auto;
}

/* base.css resets font-weight on every element, which beats SVG presentation attributes. */
.prose :deep(.figure [font-weight='600']),
.prose :deep(.figure [font-weight='600'] *) {
  @apply font-semibold;
}

/* Formulas fit a phone too: smaller type there, and the card's full width. */
.prose :deep(math) {
  @apply -mx-[18px] sm:mx-0 px-2 sm:px-4 py-5 rounded-lg bg-gray-100 text-[3.4vw] sm:text-xl overflow-x-auto;
}

/* A table is a grey card like a figure's: an amber rule under its header, white lines between rows, and
   the bold title above it joins the card beside an amber line. A phone stacks the rows of a wide table,
   each value under its column's heading. `block` undoes Tailwind's `table` utility, which the class
   name also matches and which would stop the card from scrolling. */
.prose :deep(.table) {
  @apply block -mx-[18px] sm:mx-0 px-[18px] sm:px-6 py-2 sm:py-3 bg-gray-100 sm:rounded-2xl overflow-x-auto;
}

.prose :deep(table) {
  @apply w-full text-[15px] leading-snug;
}

.prose :deep(th),
.prose :deep(td) {
  @apply py-2.5 pr-4 last:pr-0 text-left align-top border-b-2 border-white;
}

.prose :deep(th) {
  @apply align-bottom font-semibold border-amber-400;
}

.prose :deep(tr:last-child td) {
  @apply border-b-0;
}

.prose :deep(.num) {
  @apply text-right tabular-nums whitespace-nowrap;
}

.prose :deep(p:has(> strong:only-child):has(+ .table)) {
  @apply -mx-[18px] sm:mx-0 px-[18px] sm:px-6 pt-5 sm:pt-6 pb-1 bg-gray-100 sm:rounded-t-2xl text-lg sm:text-[22px] leading-snug text-balance;
}

.prose :deep(p:has(> strong:only-child):has(+ .table) strong) {
  @apply block pl-4 border-l-4 border-amber-400 font-semibold;
}

.prose :deep(p:has(> strong:only-child) + .table) {
  @apply -mt-5 sm:-mt-[22px] sm:rounded-t-none;
}

@media (width < 40rem) {
  .prose :deep(.wide thead) {
    @apply sr-only;
  }

  .prose :deep(.wide tr),
  .prose :deep(.wide td) {
    @apply block;
  }

  .prose :deep(.wide tr) {
    @apply py-3 border-b-2 border-white last:border-b-0;
  }

  .prose :deep(.wide td) {
    @apply p-0 pt-1.5 text-left whitespace-normal border-0;
  }

  .prose :deep(.wide td:first-child) {
    @apply pt-0 text-base font-semibold;
  }

  .prose :deep(.wide td:not(:first-child)::before) {
    content: attr(data-label);
    @apply block text-[13px] leading-5 font-medium text-gray-500;
  }
}

.prose :deep(ol) {
  @apply list-decimal pl-6 space-y-2;
}
</style>
