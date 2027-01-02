-- 公开数据与编辑源分离，按文章和产物类型分行，避免长正文与专题数据叠加到 D1 单行上限。
CREATE TABLE public_editions (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY (post_id, kind)
);
--> statement-breakpoint
CREATE TRIGGER clear_public_editions AFTER UPDATE OF status, slug ON posts
WHEN NEW.status = 'draft' OR OLD.slug <> NEW.slug
BEGIN
  DELETE FROM public_editions WHERE post_id = OLD.id;
END;
