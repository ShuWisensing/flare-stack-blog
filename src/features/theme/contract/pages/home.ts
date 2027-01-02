import type { PostItem } from "@/features/posts/schema/posts.schema";

export interface HomePageProps {
  picks: Array<{ id: string; title: string; slug: string; date: string }>;
  posts: Array<PostItem>;
  pinnedPosts?: Array<PostItem>;
  popularPosts?: Array<PostItem>;
  trackingPosts: Array<PostItem>;
  paperPosts: Array<PostItem>;
  practicePosts: Array<PostItem>;
}
