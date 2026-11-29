import { describe, expect, it } from 'vitest';
import { posts, renderPost } from '@/blog/posts';

describe('blog posts', () => {
  it('have unique slugs', () => {
    expect(new Set(posts.map((post) => post.slug)).size).toBe(posts.length);
  });

  it.each(posts)('$slug renders its figures and links', ({ markdown }) => {
    const page = document.createElement('div');
    page.innerHTML = renderPost(markdown);
    const alts = [...markdown.matchAll(/!\[([^\]]*)\]\(/g)].map((m) => m[1]);
    const titles = [...page.querySelectorAll('svg > title')];

    expect(page.childElementCount).toBeGreaterThan(0);
    expect(page.querySelectorAll('svg')).toHaveLength(alts.length);
    expect(titles.map((title) => title.textContent)).toEqual(alts);
    for (const link of page.querySelectorAll('a')) {
      expect(link.getAttribute('rel')).toBe('noreferrer');
    }
  });
});
