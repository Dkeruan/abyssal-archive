import "../styles.css";
import { blogs, projects } from "./content.js";
import { siteHref } from "./site-paths.js";

const archive = document.querySelector("[data-archive]");
const kind = archive?.dataset.archive;
const entries = kind === "projects" ? projects : blogs;
const isProjects = kind === "projects";
const list = archive?.querySelector("[data-archive-list]");

function makeParagraphs(paragraphs) {
  return paragraphs.map((text) => {
    const paragraph = document.createElement("p");
    paragraph.textContent = text;
    return paragraph;
  });
}

function makeProjectLinks(entry) {
  const nav = document.createElement("nav");
  nav.className = "archive-project-links";
  nav.setAttribute("aria-label", `${entry.title} links`);

  if (entry.links?.blog) {
    const blogLink = document.createElement("a");
    blogLink.href = siteHref(entry.links.blog);
    blogLink.textContent = "Blog ↗";
    nav.append(blogLink);
  }

  if (entry.links?.github) {
    const githubLink = document.createElement("a");
    githubLink.href = entry.links.github;
    githubLink.target = "_blank";
    githubLink.rel = "noreferrer";
    githubLink.textContent = "GitHub ↗";
    nav.append(githubLink);
  }

  return nav;
}

function createEntry(entry) {
  const article = document.createElement("article");
  article.className = "archive-entry";
  article.id = entry.id;

  const heading = document.createElement("div");
  heading.className = "archive-entry-heading";
  const label = document.createElement("p");
  label.className = "project-meta";
  label.textContent = entry.label;
  const title = document.createElement("h2");
  if (isProjects) title.textContent = entry.title;
  else {
    const postLink = document.createElement("a");
    postLink.href = siteHref(entry.href);
    postLink.textContent = entry.title;
    title.append(postLink);
  }
  heading.append(label, title);

  const summary = document.createElement("p");
  summary.className = "archive-summary";
  summary.textContent = entry.summary;

  const footer = document.createElement("div");
  footer.className = "archive-entry-footer";

  if (isProjects) {
    const overview = document.createElement("div");
    overview.className = "archive-project-overview";
    const image = document.createElement("img");
    image.src = siteHref(entry.image);
    image.alt = entry.imageAlt;
    image.loading = "lazy";
    image.decoding = "async";
    const imageFrame = document.createElement("figure");
    imageFrame.className = "archive-project-image";
    imageFrame.append(image);
    overview.append(imageFrame, summary);

    const details = document.createElement("details");
    details.className = "archive-details";
    const toggle = document.createElement("summary");
    toggle.textContent = "Project details";
    const body = document.createElement("div");
    body.className = "archive-detail-copy";
    body.append(...makeParagraphs(entry.paragraphs));
    details.append(toggle, body);

    const destination = document.createElement("a");
    destination.className = "archive-item-link";
    destination.href = siteHref(`index.html#${entry.id}`);
    destination.textContent = "View this project in the scene ↗";

    const projectLinks = makeProjectLinks(entry);
    footer.append(details, ...(projectLinks.childElementCount ? [projectLinks] : []), destination);
    article.append(heading, overview, footer);
  } else {
    const readPost = document.createElement("a");
    readPost.className = "archive-item-link";
    readPost.href = siteHref(entry.href);
    readPost.setAttribute("aria-label", `Read blog: ${entry.title}`);
    readPost.textContent = "Read post ↗";
    footer.append(readPost);
    article.append(heading, summary, footer);
  }
  return article;
}

if (list) list.append(...entries.map(createEntry));
