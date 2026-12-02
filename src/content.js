export const projects = [
  {
    key: "flight",
    id: "flight-tracker",
    index: "01",
    title: "Flight path tracking",
    label: "PROJECT / 01",
    summary: "I sampled ADS-B transmissions with an RTL-SDR, demodulated and decoded them, parsed aircraft positions with Python, and built an interactive dashboard to follow flights.",
    image: "assets/project-images/flight_tracker_screenshot_1.png",
    imageAlt: "Interactive map showing aircraft positions and their flight paths near Chicago.",
    paragraphs: [
      "I wanted to follow an aircraft broadcast from the antenna all the way to a map. An RTL-SDR samples ADS-B transmissions, which I demodulate and decode before parsing aircraft position reports with Python.",
      "The dashboard brings those reports into an interactive view of aircraft and their flight paths. The project was a useful exercise in turning a low-level signal into something people can explore directly.",
    ],
    links: {
      blog: "blogs/flight-path-tracking/index.html",
      github: "https://github.com/Dkeruan/RTL-SDR-Flight-Tracker",
    },
  },
  {
    key: "auxetic",
    id: "auxetic-materials",
    index: "02",
    title: "Auxetic material networks",
    label: "PROJECT / 02",
    summary: "I studied whether disordered polymer-foam networks could show auxetic behavior, then modeled, laser-cut, and 3D-printed specimens to compare their structures and deformation.",
    image: "assets/project-images/auxetic00004.png",
    imageAlt: "Red 3D-printed open-cell network specimen.",
    paragraphs: [
      "Auxetic materials have a negative Poisson’s ratio: they widen when stretched and narrow when compressed. This project asked whether disordered polymer-foam networks, rather than only regular lattices, could show that response.",
      "I wrote Python scripts to represent foam fibrils as bonds and build 2D networks from simulated node positions. I laser-cut foam samples, created 3D network models, and printed open-cell specimens. After shearing and compressing the samples, I tracked marked nodes across image sequences to estimate strain and Poisson’s ratio.",
      "The result connected the geometry of a network to how it deforms, while giving me a physical set of 3D-printed structures to compare with the models.",
    ],
  },
  {
    key: "sentiment",
    id: "sentiment-analysis",
    index: "03",
    title: "Financial headline sentiment",
    label: "PROJECT / 03",
    summary: "A tool that matches company names in financial RSS headlines, estimates sentiment in context, and organizes the results in a co-mention network and timeline.",
    image: "assets/project-images/sentiment_1.png",
    imageAlt: "Company sentiment snapshot with estimated negative, neutral, and positive headline probabilities.",
    paragraphs: [
      "This tool looks for how selected companies are discussed in financial news. It reads RSS headlines, matches company names and aliases, then uses a fine-tuned DistilBERT model to estimate negative, neutral, or positive sentiment in context.",
      "A co-mention network and timeline summarize the estimates alongside the source articles, so a reader can move from a pattern back to the headlines behind it.",
    ],
  },
];

export const blogs = [
  {
    key: "flight-note",
    id: "flight-path-tracking",
    index: "01",
    title: "Building a local ADS-B flight tracker",
    label: "BLOG / 01",
    summary: "From a radio sample to aircraft on a map: the receive, decode, and visualization chain.",
    href: "blogs/flight-path-tracking/index.html",
    paragraphs: [
      "The interesting part was the whole chain: sampling the 1090 MHz ADS-B signal with an RTL-SDR, demodulating and decoding it, parsing position reports in Python, then drawing aircraft and flight paths in an interactive dashboard.",
      "Each stage changes the shape of the data. The receiver starts with radio energy; the finished view turns valid position messages into a route someone can follow.",
    ],
  },
  {
    key: "fringe-note",
    id: "fringe-atlas",
    index: "02",
    title: "Fringe Atlas: a small wave experiment",
    label: "BLOG / 02",
    summary: "Two coherent sources, one shifting pattern, and a simple way to explore interference.",
    href: "blogs/fringe-atlas/index.html",
    paragraphs: [
      "Fringe Atlas is a playful visual experiment with two coherent sources. As their relative phase changes, so does the pattern of constructive and destructive interference across a plane.",
      "The model is an idealized, damped scalar-wave field. The signed displacement shows the local wave value; relative intensity is a separate view of how strongly the two waves reinforce at each point. It is a compact way to make interference something you can explore by changing the sources.",
    ],
  },
];

export const entriesByKey = Object.fromEntries(
  [...projects, ...blogs].map((entry) => [entry.key, entry]),
);
