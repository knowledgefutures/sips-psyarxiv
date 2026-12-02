-- News posts, written by admins under Staff → News: Markdown, as the editor writes it. A null
-- published_at is a draft; a later one is scheduled. `revision` counts saves, so an autosave
-- can't overwrite an edit it hasn't seen. Seeded with the old blog (blog.psyarxiv.com), converted
-- by tools/news/from-wordpress.ts.
CREATE TABLE `news_posts` (
  `id` text PRIMARY KEY NOT NULL,
  `slug` text NOT NULL,
  `title` text DEFAULT '' NOT NULL,
  `body` text DEFAULT '' NOT NULL,
  `author_name` text,
  `tags` text DEFAULT '[]' NOT NULL,
  `published_at` text,
  `revision` integer DEFAULT 1 NOT NULL,
  `updated_by` text,
  `created_at` text DEFAULT (datetime('now')) NOT NULL,
  `updated_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `news_posts_slug_idx` ON `news_posts` (`slug`);
--> statement-breakpoint
CREATE INDEX `news_posts_published_idx` ON `news_posts` (`published_at`);
--> statement-breakpoint
INSERT INTO news_posts (id, slug, title, body, author_name, tags, published_at, created_at, updated_at) VALUES ('06751b34-ae97-4b25-a033-455d9ed76e7e', 'psyarxiv-faq', 'PsyArXiv Frequently Asked Questions', '*Update 2024-05-22: Expanded FAQ is now here [https://blog.psyarxiv.com/faq-frequently-asked-questions/](https://blog.psyarxiv.com/faq-frequently-asked-questions/) please update your bookmarks.*

**What is a preprint?**

A preprint is a draft of a scholarly manuscript made available to the public prior to publication in a peer-reviewed journal.

**Why post a preprint?**

Making one’s work available as a preprint has several advantages. First, it rapidly disseminates the findings of your research (it takes just minutes to upload a paper to PsyArXiv). Second, you can receive feedback rapidly and prior to submission to a peer-reviewed journal. This improves the overall quality of scholarship. Third, preprints submitted to PsyArXiv are available to anyone with Internet access; this allows scholars, citizens, and businesses without journal subscriptions or access to academic libraries (including, importantly, those in developing nations) to access a version of scientific publications at no charge. Finally, preprints add transparency to the scientific process by allowing access to different (i.e., pre-review, pre-editorial) versions of a manuscript.

**Why upload to this particular archive?**

PsyArXiv is the premiere preprint archive for the psychological sciences, and it is run by a community organization - the [Society for the Improvement in Psychology Science](http://improvingpsych.org/). The technology is provided by the Center for Open Science, a non-profit that many psychologists are already using to share their data and other materials. New features are coming, such as commenting, that we hope will promote a rich dialogue about cutting-edge psychological research.

**How do I submit a manuscript to PsyArXiv?**

Simply visit [http://psyarxiv.com](http://psyarxiv.com) and click on “[Add a preprint](https://osf.io/preprints/psyarxiv/submit).” The site will walk you through a five-step process of uploading a new preprint or adding a preprint directly from the Open Science Framework.

When uploading a preprint to PsyArXiv, you will be asked to state whether or not there is any associated dataset is available, whether the work was preregistered, and if there are any conflicts of interest that you would like to declare.

**How do journals deal with preprints?**

Journals differ in terms of how they deal with the posting of preprints. Prior to uploading a manuscript to PsyArXiv, you should review the policies of any journal you are considering as an outlet ([SHERPA/RoMEO](http://www.sherpa.ac.uk/romeo/index.php) is a database containing the policies of most journals). Usually, preprints that do not include changes made as a part of the journal editorial and reviewing process may be made available through PsyArXiv. In some cases journals allow edited versions of a paper accepted for publication to be made available on a preprint server; however, the publisher’s version (i.e., that which includes formatting, layout, etc.) will likely remain the property of the journal (and thus not available for posting to PsyArXiv), except in the case of open-access journals. Authors can also negotiate for permission to post their preprints using tools such as the [SPARC Author Addendum](http://sparcopen.org/our-work/author-rights/brochure-html/).

**What were the motivations for creating PsyArXiv?**

PsyArXiv was founded in order to speed and improve psychological science. It was established to increase access to scientific findings and papers. Certainly all of us within academia, and a great number of the lay public, have encountered obstacles (paywalls, combing through overlapping search engines, etc.) in gaining access to articles. Such obstacles relegate access to some of the highest quality research to a privileged few. An insular, rigidly hierarchical science is a sick science.

The current journal publishing system heavily emphasizes novel, positive, unexpected results. Studies which fail to meet this threshold are often left in the proverbial “file drawer.” Yet not disseminating null results is detrimental to the quality and caliber of published work as well as to the advancement of scientific knowledge. Preprint servers enable scientists to clear their “file drawer” in the same way they might have had such studies been accepted for publication. This informs researchers about boundary conditions and reduces the repetition of failures across many labs which, at present, simply go unrecognized. Such failures end up draining public funds and waste valuable time.

Preprint servers also serves the aim of improving science by seeking to increase the quality of published work. The peer review process at most journals solicits feedback from two or three academics; in contrast, a preprint service offers the opportunity to provide and receive feedback from a broader range of academics, and can encourage feedback on the structure, presentation of analyses, and readability of a paper, in addition to the theoretical and/or empirical claims in the paper. This additional feedback can greatly improve the quality of work that is eventually published.

**Why now?**

Over the last several years, researchers, funders, and governments have increasingly recognized the need for more transparent and open science, both in the process of conducting studies and in that of disseminating results. More emphasis is being placed on attempting to replicate studies; individuals are encouraged or required to post their data and materials; analytic and methodological transparency, including reporting of null findings, has been strongly encouraged; and there has been increased recognition of the problems posed by the file drawer. All of these changes have culminated in an understanding that the current processes by which studies are discovered and, at times, disseminated stand in direct opposition to many of the aspirational goals of open science.

**Is this service a replacement for journals?**

PsyArXiv is not intended to replace journals. A preprint service is primarily intended to offer access to manuscripts *before* publication. However, in fields like physics and computer science, the popular arXiv.org preprint service (from which the PsyArXiv name comes) has become an integral part of the publication process. Posting one’s manuscript to arXiv greatly increases discoverability, meaning that one’s work is more likely to be seen, discussed, and cited. For science in the age of the Internet, the role of journals may become largely a way to collate research into relevant categories based on topic, discipline, or geography. However, formal peer review is an integral part of science, and journals play a critical role in facilitating this function.', 'Jeff Hughes', '[]', '2016-09-19 15:25:30', '2016-09-19 15:25:30', '2024-05-22 16:47:08');
--> statement-breakpoint
INSERT INTO news_posts (id, slug, title, body, author_name, tags, published_at, created_at, updated_at) VALUES ('c31910f5-f569-4bbd-a004-71818d97ce4b', 'introducing-psyarxiv', 'Introducing PsyArXiv: a preprint service for psychological science', 'PsyArXiv, a preprint service for psychology, is up and running! It was created by the [Society for the Improvement of Psychological Science (SIPS)](http://improvingpsych.org/) and the [Center for Open Science (COS)](https://cos.io/).

## Purpose

PsyArXiv is an interactive digital repository for papers on psychological science, serving two primary functions.

First, PsyArXiv serves as an open-access archive for psychological publications of all sorts. This means that researchers and the public can access publications which might otherwise be protected by a paywall. Simply uploading manuscripts of already-published papers (in accordance with journal policy, most of which allow for sharing author-formatted manuscripts) increases the availability of scientific publications. In addition, PsyArXiv provides an outlet for articles which might never otherwise be published, due to null findings.

Second, PsyArXiv is expected to be especially useful as a preprint server. Preprints are manuscripts as they exist prior to formal publication in a journal. Sharing preprints on PsyArXiv can result in feedback from others in the field, resulting in improvements, and the preprint can then be updated to reflect the revisions. This is a sort of peer review prior to actual journal submission. Posting prior to publication can also establish a precedent of a theory, design, method, or finding. Each preprint uploaded is assigned a unique DOI, with associated date and time stamps. Given the average length of the peer review and journal publishing process, uploading to PsyArXiv can firmly establish your claim over your work, to avoid getting “scooped.”

## Features

The current PsyArXiv interface onto the underlying Open Science Framework (OSF) datastore is temporary. The full interface is under development, but PsyArXiv already provides a searchable database of preprints, with free hosting of manuscripts in perpetuity (ensured by a digital preservation fund). It is also easy to integrate a preprint with other supplementary materials through the OSF, providing open access to data, materials, etc.

When PsyArXiv is updated, uploading and updating manuscripts will be even easier, with a DOI assigned upon upload. [PsyArXiv](http://psyarxiv.com)will also allow commenting on preprints, with community moderation tools to ensure that comments are productive and helpful. Stay tuned for further updates! We are excited about the development of these useful features and more.

## Questions and Information

For more information about why to use preprints, on how to post your own preprints to PsyArXiv, and more, be sure to check out our [FAQ](https://blog.psyarxiv.com/psyarxiv/2016/09/19/psyarxiv-faq/). If you have any other questions, you can email us at [info@psyarxiv.com](mailto:info@psyarxiv.com), or ask us questions on [Facebook](https://www.facebook.com/PsyArXiv/) or [Twitter](https://twitter.com/PsyArXiv).

## Acknowledgements

We would like to thank [arXiv](http://arxiv.org/) for the licensed use of their name. We would also like to thank the Center for Open Science for their hand in creating and integrating the PsyArXiv with the OSF and the new, upcoming preprint services in related fields.

arXiv is a trademark of Cornell University, used under license. This license should not be understood to indicate endorsement of content on PsyArXiv by Cornell University or arXiv.', 'Sean Rife', '[]', '2016-09-19 15:27:50', '2016-09-19 15:27:50', '2016-10-17 14:04:39');
--> statement-breakpoint
INSERT INTO news_posts (id, slug, title, body, author_name, tags, published_at, created_at, updated_at) VALUES ('fc64dec4-eaa5-4492-b585-8306d1de3393', 'psyarxiv-press-release', 'Introducing PsyArXiv: Psychology’s dedicated open access digital archive', 'Contributed by David Barner, Benjamin Brown, and Alex Holcombe

*PsyArXiv (PsyArXiv.com), psychology’s dedicated Open Access digital archive, launches today.*

Today, PsyArXiv officially launches its open access digital archive, [PsyArXiv.com](http://www.psyarxiv.com), dedicated to psychological science. PsyArXiv joins a growing collection of online archives in fields including physics, biology, linguistics, and sociology, by providing a free, open access outlet for new findings in the psychological sciences.

According to Benjamin Brown, a developmental psychologist at Georgia Gwinnett College, “PsyArXiv makes new scientific knowledge accessible to all researchers, regardless of whether their universities have access to costly journal subscriptions. In an era that some describe as one of fake news and information bubbles, PsyArXiv gives the public free, first-hand access to new science, meaning that journalists, politicians, business leaders, and high school science teachers can all download the newest science and use facts to inform their decision making, and to fuel their natural curiosity about science.”

Like other scholarly archives such as Cornell’s original arXiv.org, PsyArXiv allows researchers to upload working papers, unpublished work, and articles currently under review (preprints), making them accessible to researchers and the public at no cost. PsyArXiv also permits researchers to share their work months or years earlier than usual, while also making it openly available to the public. PsyArXiv promises to create free, open access to psychological science, even for papers that are ultimately published in journals that are only accessible to subscribers.

Alex Holcombe, a cognitive psychologist and vision scientist at the University of Sydney, notes that PsyArXiv “allows researchers to get early feedback on their work from a larger pool of peers than through traditional journal processes. This both speeds science and leads to a better final product — a revised PsyArXiv entry, eventual journal publication, or both.”

PsyArXiv provides support for multiple versions of a file, within-browser rendering of manuscripts, inclusion of supplementary files, data, and code, appropriate metadata, and links to resulting journal articles including DOIs. PsyArXiv’s infrastructure is provided by the Center for Open Science, which also provides [simultaneous search of PsyArXiv and other preprint services](https://osf.io/preprints/). Details regarding future plans for PsyArXiv, including new features, can be found at this [roadmap](https://docs.google.com/spreadsheets/d/1SocElbBjc_Nhme4-SJv2_zytBd1ys8R5aZDb3POe94c/edit#gid=1340026270).

PsyArXiv welcomes contributions from all areas of psychology, and hosts papers under review, working papers, and manuscripts that might be difficult to publish in traditional venues, such as replications of previous work or failures to replicate. Also, it allows researchers to update their files as their manuscripts benefit from community comments and the traditional journal review process. Researchers can upload papers and find out more about PsyArXiv at both [PsyArXiv.com](http://www.psyarxiv.com) and on our [blog](https://blog.psyarxiv.com), or can ask questions at [info@psyarxiv.com](mailto:info@psyarxiv.com)*.*', 'Jeff Hughes', '[]', '2016-12-08 15:46:04', '2016-12-08 15:46:04', '2016-12-08 15:47:14');
--> statement-breakpoint
INSERT INTO news_posts (id, slug, title, body, author_name, tags, published_at, created_at, updated_at) VALUES ('b603d0b7-470d-4b08-8d74-c726c9a464eb', 'apa-names-psyarxiv-preferred-preprint-service', 'APA Names PsyArXiv as Preferred Preprint Service', 'Contributed by Grace Binion, David Condon, Anita Eerland, Alex Holcombe, Hannah Moshontz, &amp; Sean Rife

On August 1st 2017, PsyArXiv was named the preferred preprint service for the APA. In their [press release](http://www.apa.org/news/press/releases/2017/08/open-science.aspx?utm_content=1501707578&utm_medium=social&utm_source=twitter), the APA highlights the benefits afforded by our service, including open access and increased discoverability. We will also be working to develop integrated submission portals that will allow submission from PsyArXiv to APA journals and vice versa. Once in place, this will allow users to easily submit the latest version of their preprint (and associated supplemental material) from PsyArXiv to journals and to solicit feedback on manuscripts submitted for review.

This initiative is a substantial step towards openness and transparency by one of the most prominent organizations in psychological research, and we hope to facilitate similar steps by other publishers. The Center for Open Science is continuing to develop the functionality underlying PsyArXiv to facilitate usage by journals (regardless of the publisher) as well as individual scholars. The central mission of PsyArXiv is to provide preprint services to promote the broad use of this vital tool for open access to psychological research. To accomplish this, we are eager to work with a wide array of publishers to ease the workflow of individuals already using preprints and to enhance visibility of preprints to promote adoption for those who are not.

We are excited that the APA has chosen to name us their preferred preprint service and look forward to many more similar opportunities.', 'Grace Binion', '[]', '2017-08-14 15:01:34', '2017-08-14 15:01:34', '2017-08-14 15:01:34');
--> statement-breakpoint
INSERT INTO news_posts (id, slug, title, body, author_name, tags, published_at, created_at, updated_at) VALUES ('c4e54bb7-82e6-4bf3-b063-0747b2535d60', 'interview-cory-costello', 'Interview: Cory Costello', '![Profile picture for Cory Costello](/images/news/2018-03-costello-profilepic-300x300.jpg)We are starting a [series of blog posts](https://blog.psyarxiv.com/tag/interview/) interviewing different authors who have posted to PsyArXiv. The goal of these posts is to spotlight different uses and experiences of PsyArXiv and to help the community get to know some of our authors a little better. In our first post, Ben Brown, Associate Professor of Psychology at Georgia Gwinnett College and Chair of the PsyArXiv Steering Committee, interviews Cory Costello, [a graduate student](https://psychology.uoregon.edu/profile/ccostell/) at the University of Oregon.

**Ben:** First of all, congratulations on your first first-authored paper and the attention that the [preprint](https://psyarxiv.com/95wgj/) has received! As I mentioned previously, PsyArXiv is starting a series of blog posts interviewing different authors about their uses and experiences of PsyArXiv. To start, would you mind introducing yourself to our readers?

**Cory:** Thanks—both for the kind words and this opportunity! My name is Cory Costello, I’m a graduate student and doctoral candidate in the Psychology Department at the University of Oregon, working primarily with Sanjay Srivastava in the Personality and Social Dynamics Lab. Before getting to Oregon, I was an MA student in the Department of Psychology at Wake Forest University, where I worked primarily with Dustin Wood (now at University of Alabama). I did my undergrad at a small, public, Liberal Arts College called New College of Florida. My research interests revolve around personality assessment/measurement, personality development, interpersonal perception, reputation, and how personality is expressed and perceived online (in online social networking environments, such as Twitter). More broadly, I’m interested in methodology, data analysis, and how to make psychological science better, more open, and more reproducible.

**Ben:** Can you tell me a little about this new method for assessing personality?

**Cory:** The basic idea of the method was to take this idea of revealed preferences and apply it to personality assessment. Revealed preference techniques are used in some areas of psychology (e.g., close relationships/attraction) and seem to be even more common in behavioral economics. The basic idea of revealed preferences is that rather than asking people about their preferences for different features (e.g., do you find confident people attractive?), you can instead infer (or reveal) their preferences by correlating some criterion (a rating, a choice behavior, etc.) with the absence or presence of those features (e.g., do they rate more confident people as being more attractive?).

We attempted to take a similar approach to personality assessment, with the assumption that personality traits primarily describe patterns of trait-relevant behavior (e.g., someone’s level of a trait like dependable means they tend to more often behave in ways that are described as dependable). So we administered a bunch of short action scenarios to participants that set up a situation (e.g., you come home and your living space is messy from your roommate cooking) and asked them how likely they would be to respond in a particular way (e.g., how likely would you be to clean up the mess?). Then, we had another group of participants rate each of these actions (e.g., cleaning up after your messy roommate) on 23 bi-polar personality adjectives (e.g., dependable/reliable vs. undependable/unreliable). The correlation between the likelihood ratings and the independently rated trait-ness (we call this action characterization in the paper) of each action is what we’re calling a revealed trait estimate. So it’s sort of like one of those old choose your own adventure novels, but where your choices are being rated, and seen as reflecting your personality.

One kind of neat thing about this approach is that its pretty flexible. In addition to having the action scenarios rated for their trait-ness, we also had them coded for expected effects (e.g., the likelihood of being rejected), which we were interested in because of their relevance to personality trait judgments (which we had been working on in a previous, related project: Wood, Tov, &amp; Costello, 2015). But in theory, you could code actions for other variables of interest.

I guess the last thing to mention is that we think this technique might be especially useful in contexts where more typical personality assessment may have problems. In our case, we were interested in applying it cross-culturally, as there have been some surprising results in cross-cultural comparisons of personality that may stem from measurement issues. Of course, some of the measurement issues may still affect revealed traits, but some might be mitigated. In particular, having a standard set of raters characterize the actions (rate their trait-ness) means that we can rule out that any cultural differences stem from using a trait term differently. For example, we can rule out that differences in revealed outgoingness between the two groups we looked at (which we found in both studies) are due to different understandings of what it means for an action to be outgoing, because that judgement is being made by a standard group. A similar technique (Situation Judgment Tasks) has been developed in the I/O psych literature on assessment to deal with some similar challenges in workplace assessment.

**Ben:** Sounds like a cool, novel approach! What do you think the benefits are of sharing such a novel approach on PsyArXiv?

**Cory:** My main motivation for sharing this particular work on PsyArXiv was to provide easier access to it. I first started working on this manuscript the summer of 2014. I had just finished my Master’s degree at Wake Forest and I hadn’t yet started the PhD program at University of Oregon. There was this 3 month gap in my access to all of the tools/resources provided by a university (library subscriptions, SPSS site license, etc.), but I was still trying to get work done on a few projects, including this one. Whenever I was searching for literature I was always so grateful to see a link to a PDF on Google Scholar (usually posted on a personal or lab website, since this was before PsyArXiv). I ended up with this list of articles I had to look up when I got access to a library subscription. I mean, it ended up working out alright in the end, but I can’t help but feel like a stronger preprint culture in psychology would have saved me a bit of a headache.

Incidentally, that summer is also when I first started learning R, which was prompted by not having access to SPSS. Necessity is a great motivator.

Had PsyArXiv existed when I first submitted this paper, I would have loved to post it earlier in the pipeline (either pre-submission, or at the time of initial submission) to elicit feedback. Sanjay Srivastava, Gerard Saucier, and I did that with a different [paper](https://osf.io/preprints/psyarxiv/b36tv), and received some interesting and helpful feedback on Twitter.

**Ben:** It sounds like that’s a pretty stable (and awesome!) motivating factor. How likely are you to share work on PsyArXiv in the future? Why?

**Cory:** I hesitate to say 100% likely—I have a pretty unshakable sense of uncertainty about just about everything. With that said, I’d say I’m extremely likely (effectively 100% likely) to share my work on PsyArXiv in the future. I’d say my primary motivation is still making the manuscript easier to access. As I alluded to in my last email, I’d like to get more in the habit of sharing pre-submission/working papers on PsyArXiv to elicit feedback, and so I suspect my motivation to share work on PsyArXiv will be increasingly driven by seeking feedback. I’m working on a few different manuscripts right now, and I think we (Sanjay and I) will post pre-prints at the time of initial submission (maybe before that; he and I haven’t explicitly discussed that yet).

One day, I’d like to post them before submission to potentially get feedback that I can incorporate into the manuscript before the initial submission, but I just don’t know if that extended timeline makes sense at my current career stage. In my perfect world, hiring committee expectations would be calibrated to a more extended timeline like that (e.g., preprints on a CV would be seen more positively; grad students would be expected to have fewer pubs, more preprints; etc.), but I don’t know if the field is there yet. So, for the time being, my goal is to post a preprint on PsyArXiv concurrently to submitting it to a journal, but hopefully I’ll be able to move posting the preprint to an earlier point in that pipeline eventually.

**Ben:** Thanks! What has been your experience of sharing your work on PsyArXiv? Anything surprising?

**Cory:** It’s been a positive experience. I’ll admit, it was nerve-racking when we posted the first preprint I was involved in (Sanjay posted the [preprint](https://psyarxiv.com/b36tv/)), especially because we posted that at the time of initial submission. I had this sort of slight feeling of dread: ‘what if there was some obvious mistake in the manuscript or data/code we posted?! At least if these things come up in peer review it’s private!’ But, in the end, it was fine, and led to some really great feedback on [Twitter](https://twitter.com/costellock).

I think the most surprising thing occurred with that same preprint I just mentioned. I was telling someone about the project recently, and they responded with, “Oh, this is the preprint you guys posted in PsyArXiv, right?” I guess I still sort of have in my mind that if a paper hasn’t been published in a journal, no one would know or care about it. But that preprint has been downloaded quite a bit (314 as of today). We’re still figuring out what to do with that manuscript (it was rejected on our initial submission), but I feel really grateful that the work is available to others in the meantime.

**Ben:** That’s encouraging to hear that PsyArXiv has helped to make your work more visible. Are there any new features you would like to see from PsyArXiv in the future?

**Cory:** I’d like to see features that sort of perform the curating role that journals often perform. It might be helpful if it recommended similar preprints (to the one you’re viewing). One thing that I think would be cool, and maybe the blog is aimed at doing this, would be to have some sort of monthly list of preprints (similar to subscribing to a journal). I’m thinking some sort of most viewed/downloaded set of preprints within topic area(s) the person has indicated interest.

**Ben:** Thanks for those ideas, Cory! I’ll pass them along and see what we can do. One last question: What would you say to a friend who is thinking about posting?

**Cory:** I would say go for it! It’s a great way to get your work out there – both so that people learn what you found, and so they can tell you how the work can be improved. Plus, it’ll make it easier for folks to find your work if they’re in between universities and still trying to get their research done.', 'Jeff Hughes', '["interview"]', '2018-03-21 12:00:04', '2018-03-21 12:00:04', '2018-08-16 23:25:11');
--> statement-breakpoint
INSERT INTO news_posts (id, slug, title, body, author_name, tags, published_at, created_at, updated_at) VALUES ('294f6b67-6789-40aa-8a44-9bbe2c535150', 'licensing-work-psyarxiv', 'Licensing your work on PsyArXiv', '*By Hannah Moshontz*

## **What is a license?**

When you create something, you are its legal owner (i.e., you hold the copyright) until or unless you give it to someone else (e.g., a publisher) or place it in the public domain. Under fair use, other people can legally copy portions of a non-public work without getting permission from the copyright holder for purposes like teaching and criticism or commentary. A license is a means by which a copyright holder gives permission to other people or organizations about using, copying, and distributing their work for purposes beyond fair use. It puts in specific terms how a work can (and cannot) be used and specifies whether and how attributions should be made.

## **What are the licensing options on PsyArXiv?**

Although anyone can license work that they own [however they’d like to](https://creativecommons.org/licenses/) and [can indicate as such on their preprint](https://wiki.creativecommons.org/wiki/Marking_your_work_with_a_CC_license), PsyArXiv supports two Creative Commons licensing options that will meet most posters’ needs. By default, works uploaded to PsyArXiv have no license, but a license can be added by the user anytime before or after submission. As described in more detail below, the two licenses PsyArXiv supports are: CC0 (specifically, CC0 1.0 Universal), which places work in the public domain, and CC-By (CC-By Attribution 4.0 International) which allows others to use and build on a work as long as they give the original author credit.

As of April 17, 2018, the majority of PsyArXiv uploads have a CC-By attribution (57%) and fewer have a CC0 (29%) or no license (13%).

![Bar graph depicting number of preprints using various licenses. The bar on the left shows that 57% of preprints use a CC-By license. The middle bar shows that 29% use a CC0 license. The bar on the right represents preprints with no license, which is 13% of the total.](/images/news/2018-05-rplot-300x191.png)

## **What should I consider when making a decision about licensing the work I post on PsyArXiv?**

Typically, as psychological scientists, we want our work to be read, built upon, shared in full with others, and used to develop tools or interventions. Most of us also expect and assume that when someone describes our work, shares it, builds on it, or otherwise uses it, they will include a citation and perhaps a link to a URL where our work can be accessed. These preferences and expectations fit well with a CC-By license, which allows you to retain copyright and get credit while letting other people use your work freely.

In some instances, though less commonly for written work, we want people to use our work however they’d like, meaning that they can copy it in full, modify it, and profit from it without giving us any credit. These preferences fit well with a CC0 license, which puts work in the public domain. Works in the public domain belong to or are available to the public as a whole without being subject to copyright.

## **What are the benefits of licensing posted work?**

In the absence of a license, readers must make guesses and assumptions about our preferences and expectations. Many PsyArXiv readers may reasonably assume that they can use posted work just as they use scholarly products in journals and other publication venues (fair use). Many of us don’t mind–and indeed want–people to use our work in ways that extend beyond fair use (e.g., distributing it in a coursebook for students). When this is the case and we do not license our work, we leave it to our readers to intuit our preferences and introduce ambiguity around the legality of dissemination, distribution, and reuse.

## **When can I license my work on PsyArXiv?**

If you hold the copyright of a work you are posting to PsyArXiv (e.g., if you are the author and haven’t given rights to anyone else), then you can license it. If you have given away rights in part or whole, you may still be able to license it. Often, copyright agreements that academic authors make with non-open access publishers transfer ownership completely to publishers and give them the exclusive rights to a particular version of the article (e.g., the post-peer review, formatted version). Many such publishing agreements allow the authors to retain some rights, like the right to self-archive and the retention of copyright associated with the pre-peer-review version (i.e., the pre-print), in ways that allow the author to license the preprint as CC-By or CC0. Each agreement is different and additional complexities are introduced by other agreements authors may have made, for example, related to institutional repositories at their university.

If you are uncertain about whether you can post or post and license a particular work–for example, an article that has been published in a journal–utilize the many free resources that can help you understand your rights (e.g., [SHERPA/RoMEO](http://www.sherpa.ac.uk/romeo/index.php), [Creative Commons](https://wiki.creativecommons.org/wiki/Before_Licensing)). Many institutions have legal scholars in the library who can assist you in understanding your specific copyright agreement, and who can help you modify copyright agreements or otherwise retain rights as desired before you’ve published your work.

## **Additional resources related to fair use and licenses**

- [Copyright, Fair Use, and the Creative Commons](http://guides.library.stonybrook.edu/copyright) Stonybrook University Libraries
- American Library Association [Fair Use Evaluator Tool](http://librarycopyright.net/resources/fairuse/index.php)
- [Copyright and Your Dissertation or Thesis](http://media2.proquest.com/documents/copyright_dissthesis_ownership.pdf) (Kenny Crews, 2013)
- [SHERPA/RoMEO](http://www.sherpa.ac.uk/romeo/index.php) – archive of journals open access and self-archiving policies
- Creative Commons: [about Creative Commons licenses](https://creativecommons.org/licenses/), [considerations for licensing your work](https://wiki.creativecommons.org/wiki/Before_Licensing), [choosing a license](https://creativecommons.org/choose/)

Thank you to [Haley Walton](https://library.duke.edu/about/directory/staff/7237), Outreach Coordinator for Open Access at Duke University Perkins Library, for consulting on this piece.', 'Jeff Hughes', '["license","licensing"]', '2018-05-14 08:00:42', '2018-05-14 08:00:42', '2018-05-14 23:44:40');
--> statement-breakpoint
INSERT INTO news_posts (id, slug, title, body, author_name, tags, published_at, created_at, updated_at) VALUES ('7bd35c5e-92de-4ecc-83f7-bd3c6767e688', 'interview-christopher-brydges', 'Interview: Christopher Brydges', '![Profile picture for Christopher Brydges](/images/news/2018-08-image1-260x300.jpg)This is a continuation of [a series of blog posts](https://blog.psyarxiv.com/tag/interview/) interviewing different authors who have posted to PsyArXiv. The goal of these posts is to spotlight different uses of PsyArXiv and to help the community get to know some of our authors a little better. In this post, Hannah Moshontz, a graduate student at Duke University and a member of the PsyArXiv Steering Committee, interviews Christopher Brydges ([@ChrisBrydgesPhD](https://twitter.com/ChrisBrydgesPhD)), Postdoctoral Research Associate at Colorado State University who responded to [a tweet](https://twitter.com/hmoshontz/status/1012060192429703170) asking people about unusual uses of PsyArXiv.

**Hannah:** Can you tell me a bit about your manuscript? What did you find? How does this project relate to your other work?

**Chris:** The original study was an undergraduate’s research project that I supervised, examining whether working memory and/or processing speed mediated the association between fluid intelligence and ADHD symptomology in a nonclinical undergraduate student sample. (I’d really like to test this in a clinical sample, but given the time and sample size required for the project it wouldn’t have been feasible for the undergraduate student’s project). We found that working memory, but not processing speed, fully mediated deficits in fluid intelligence associated with ADHD symptoms in this sample. This study was conducted in 2014, and was published in the [Journal of Neuropsychology in 2015](https://onlinelibrary.wiley.com/doi/abs/10.1111/jnp.12096). The paper that was put on PsyArXiv as a [preprint](https://psyarxiv.com/wk5as) was a reanalysis of this data—rather than examining average reaction time, we looked at variability of reaction time and found that this (and working memory) fully mediated the ADHD–fluid intelligence associations.

My research has always been examining higher-order cognition, particularly developmental aspects of it (typical childhood development, typical aging, and development in children born very preterm) and this was the first time I was supervising a student’s research project, so this project seemed like a good way to conduct a study that was still somewhat in my area of expertise, but was also of some interest/relevance to the student—she’s now working as a clinical psychologist.

**Hannah:** You mentioned this preprint to me after I tweeted asking people about unusual uses of PsyArXiv, and you mentioned that you uploaded this preprint to make your CV more competitive for a job application. Tell me more about why you decided to post it, and what advantages you expected it to give you on the market. Do you have any evidence that it helped you how you thought it would?

**Chris:** In late 2017, I was coming towards the end of my contract for my postdoc position at the University of Western Australia—my PI at the time very kindly extended my contract for about 10 weeks, but didn’t have funding for any longer—and I was looking for a new job. I came across the advert for the postdoc position I’m now working in, and after reading the job description, finding the Google Scholar profile of my current PI, the lab website, etc., I had a pretty clear idea of where I could improve my application—in my case, learning about intra-individual variability in response time, what it’s thought to be a measure of, and how to calculate it. I was lucky to have this previously collected data that I could use to try out this new technique. From there, I spent a weekend going through the analyses step by step and writing a draft of the paper before sending it to the two coauthors from the original paper. Once they were happy with it, we put it on PsyArXiv and submitted it for publication.

I wanted it to go onto PsyArXiv because it’s my belief that if I’m going to include absolutely anything on my CV, I need to be able to provide verifiable proof that I have experience in that area/can conduct that particular analysis/can program in that particular language, etc. I don’t think it would’ve been worth nearly as much for me to say “I saw the job description and spent last week learning about intra-individual variability”! I think that my application had to be at least quite strong to begin with, but doing this hopefully showed that I was serious about the job, I’m a fast learner, and productive researcher. My PI has said expressed similar sentiments—my application was strong, but the preprint definitely added a couple of bonus points. Even though I had my own data to do this with, I believe that in the future this will be easier for motivated applicants to do themselves due to the number of open datasets being published now.

**Hannah:** How did you hear about PsyArXiv? Any general reflections on the value of using it? Any costs or fears related to using PsyArXiv (realized or not)?

**Chris:** I have quite a few projects on PsyArXiv and the Open Science Framework now, yes—a combination of preprints of papers submitted to peer-reviewed journals, and null results that have been written up to show that we attempted this research. The School of Psychological Science at the University of Western Australia (where my previous postdoc position was) is very progressive in terms of open science, and I heard about PsyArXiv and preprints during a meeting there. My biggest fear has been that I would get an email from someone saying that I’d analysed my data completely incorrectly, that I’m incompetent and should never step foot on university land again—this hasn’t happened yet though, fortunately! It actually means that my research practices have improved—after analysing data, writing everything up, the last thing I do before uploading everything is put all the data in a folder and run the scripts/code to get the results one more time, just to double check. This last check hasn’t caught anything yet, which means that everything I’ve uploaded so far should work and be consistent with the numbers in the papers. No one’s contacted me or anything, though I think I’ve got a few more likes, retweets, and followers on Twitter because I occasionally retweet PsyArXiv-bot when I upload something there.

**Thank you, Chris!**', 'Jeff Hughes', '["interview"]', '2018-08-17 09:00:39', '2018-08-17 09:00:39', '2018-08-16 23:24:38');
--> statement-breakpoint
INSERT INTO news_posts (id, slug, title, body, author_name, tags, published_at, created_at, updated_at) VALUES ('ee15c239-4bf3-4238-a7b2-025061a39f38', 'pax-member-institutions', 'PAX Member Institutions', '(See an updated list of our member institutions [here](https://blog.psyarxiv.com/psyarxiv-member-institutions/).)

The PsyArXiv Scientific Advisory Board would like to express deepest gratitude to all of our member institutions. PsyArXiv was founded on the generous support of the Center for Open Science and has since transitioned to an institutional membership model to sustain high-quality service to the discipline of psychology and its allied fields. Our member institutions provide invaluable financial and strategic support. They are each integral in helping us maintain the quality of our service, and without them, PsyArXiv would not be running today. Thank you to each of the following institutions:

![](/images/news/2020-09-carnegie-300x191.png)

![](/images/news/2020-09-logo-mpdl-twocolor-dark-var1-box-300x161.png)

![](/images/news/2020-09-osu-primarylogo-2-compressor-1024x410.jpg)

![](/images/news/2020-09-rice-300x60.png)

![](/images/news/2020-09-tufts-300x130.png)

![](/images/news/2020-09-arizona-300x71.png)

![](/images/news/images.ctfassets.net-mrbo2ykgx5lt-42792-6d02cf8cfa9ae505f89a9803cb4c02f5-bern.png)

![](/images/news/2020-09-universiteitleidenlogo.svg-300x133.png)

![](/images/news/2020-09-minnesota-300x103.png)

![The University of Melbourne - Course Seeker](https://courseseeker.edu.au/assets/images/institutions/3036.png)

![](/images/news/2020-09-oregon-1.png)

![](/images/news/2020-09-unisheff-300x136.png)

![](/images/news/2020-09-univic-300x133.png)

![](/images/news/2025-03-uu-logo-en-geenwitruimte-1024x348.png)', 'Grace Binion', '[]', '2020-09-21 02:04:03', '2020-09-21 02:04:03', '2025-09-29 19:14:29');
--> statement-breakpoint
INSERT INTO news_posts (id, slug, title, body, author_name, tags, published_at, created_at, updated_at) VALUES ('5a4faa46-955a-4b4b-aa82-2035495fc5ba', 'manymodels', 'Not One but many Models of Open-Access Publishing', '**Not One but Many Models of Open-Access Publishing**

David M. Condon,1 Jack Arnal,2 Grace Binion,3 Benjamin Brown,4 Katherine S. Corker5

1 University of Oregon, 2 McDaniel College, 3 Emory University School of Medicine, 4 Georgia Gwinnett College, 5 Grand Valley State University

As members of the Scientific Advisory Board for *PsyArXiv*, we are responding to the invitation for feedback in the recent article by APS President Shinobu Kitayama entitled “The Open-Access Model of Journal Publishing.” The piece provides an insightful introduction to Open Access (OA) from APS leadership, and we were particularly enthusiastic about the news that *Advances in Methods and Practices in Psychological Science* (AMPPS) will become a fully OA journal in 2021. Our response adds to Dr. Kitayama’s thoughts by addressing topics that warrant further explanation. These topics include the need to situate outlets like *PsyArXiv* in discussions about Open Access, as well as the broader need to distinguish between various types of OA publication models.

*What is PsyArXiv?*

*PsyArXiv* is an open access preprint repository for psychological research. Established in 2016, *PsyArXiv* serves the psychological science community, just as *bioRxiv* and *arXiv* serve the disciplines of biology, physics, mathematics, computer science, and related fields. Despite its short history, *PsyArXiv* has been widely embraced among psychological researchers. The service is already receiving an average of nearly 20 new manuscript submissions *per day*, download rates of more than 5,000 per day, and a 147% increase in pageviews from 2019 to 2020 (year-to-date). Works deposited in *PsyArXiv* enjoy high discoverability regardless of the ultimate journal outlet, although it is important to note that a substantial proportion of these works have not (yet) undergone peer review. Each preprint is given a unique digital object identifier (DOI), indexed by Google Scholar, and briefly evaluated for consistency with *PsyArXiv*‘s terms of use by a volunteer member of our moderation team. The costs of providing these services have historically been supported by the Center for Open Science and, more recently, by the university library systems of our member institutions. We think our rapidly growing usage rates indicate clear demand for access to psychology research findings among consumers who lack institutional access, including members of the general public.

*How does PsyArXiv relate to the Open Access models Kitayama mentions?*

The Open Access movement has proliferated in numerous directions over the last two decades, and a color-naming system has evolved in an attempt to simplify this diversity. *PsyArXiv* is classified in this system as “green” OA because it is a repository for authors who seek to freely share their scholarly output with both consumers (readers) and producers of research (Samberg et al., 2018). The niches that Kitayama has described – serving “cutting-edge” and “nontraditional” research projects – are both examples of “gold” OA. These outlets are peer-reviewed journals that publish open articles and make use of article publishing charges (APCs). This approach differs substantially from traditional publishing models where peer-reviewed articles are published without expense for the authors, but at substantial expense to libraries; further, articles are locked away behind a “paywall.” Many readers of the *APS Observer* are likely familiar with hybrid approaches as well (sometimes called “paid open access”). This model gives authorship teams the choice, after peer-review, to pay APCs to add open access publishing to their accepted paper, or they can choose to publish without expense by effectively signing away the licensing rights to their article. Many additional variations exist, each with its own color-name (see Barnes, 2020 and Samberg et al., 2018).

Though the traditional subscription-based publishing model is clearly under pressure, there is little consensus about the best long-term fix. Many of the largest consumers of research (i.e., university libraries) have recently sought to negotiate “transformative agreements” that seek to resolve the unsustainable financial burdens of bundled subscription agreements – the so-called “Big Deals” between libraries and publishers. The downstream consequences of this unresolved turmoil has caused confusion for scientists who seek to publish their findings in prestigious and widely-accessible outlets on a tight budget. Kitayama’s summary highlights the tension among these goals, but only within the context of gold OA models. In short, more prestigious outlets tend to be more expensive (though the correlation is not perfect), and there are good reasons to be concerned about this association.

*Can PsyArXiv help to address these concerns?*

We think it does. At the most fundamental level, *PsyArXiv* complements all forms of publishing by equitably providing psychological researchers with a free, simple, and immediate outlet that can be accessed by anyone with reliable internet service. This gives early access to timely research findings, provides an alternative access option for works that are not published openly, increases discoverability (Norris et al., 2008; Lewis, 2018), and reduces the file-drawer problem (Franco et al., 2014). Beyond this, the *PsyArXiv* infrastructure allows for further innovation in psychology publishing that can build on the benefits of open access. These might include overlay journals, which have gained considerable attention in other scientific disciplines recently and provide peer-review and/or editorial curation of content posted on *arXiv* (for examples, see [*Discrete Analysis*](https://discreteanalysisjournal.com/) and [*The Open Journal of Astrophysics*](https://astro.theoj.org/)). Models like these offer the potential for niche journals to flourish in a manner that would not be viable within the traditional publishing ecosystem. In short, we hope that researchers, including submitters to APS journals, will take advantage of APS’ generous article posting policies and make copies of their pre- and post-publication work available for the community at *PsyArXiv*, thereby helping the community capitalize on these many benefits.

**References**

Barnes, L. (2020, August 11). Green, Gold, Diamond, Black – what does it all mean? [https://doi.org/10.11647/OBP.0173.0089](https://doi.org/10.11647/OBP.0173.0089)

Franco, A., Malhotra, N., &amp; Simonovits, G. (2014). Publication bias in the social sciences: Unlocking the file drawer. *Science, 345*(6203), 1502-1505. [https://doi.org/10.1126/science.1255484](https://doi.org/10.1126/science.1255484)

Kitayama, S. (2020). The open-access model of journal publishing. *APS Observer, 33*(7). [https://www.psychologicalscience.org/observer/open-access-journal-publishing](https://www.psychologicalscience.org/observer/open-access-journal-publishing)

Lewis, C. L. (2018). The open access citation advantage: Does it exist and what does it mean for libraries? *Information Technology and Libraries, 37*(3), 50-65. [https://doi.org/10.6017/ital.v37i3.10604](https://doi.org/10.6017/ital.v37i3.10604)

Norris, M., Oppenheim, C., &amp; Rowland, F. (2008). The citation advantage of open‐access articles. *Journal of the American Society for Information Science and Technology, 59*(12), 1963-1972. [https://doi.org/10.1002/asi.20898](https://doi.org/10.1002/asi.20898)

Samberg, R., Wolfe, M., Scott, K., Taylor, A., Barclay, D., Hruska, M., Chan, J., &amp; Anderson, I., and the University of California Libraries (2018, February 27). Pathways to Open Access. [https://libraries.universityofcalifornia.edu/groups/files/about/docs/UC-Libraries-Pathways%20to%20OA-Report.pdf](https://libraries.universityofcalifornia.edu/groups/files/about/docs/UC-Libraries-Pathways%20to%20OA-Report.pdf)', 'Grace Binion', '[]', '2020-10-29 16:14:49', '2020-10-29 16:14:49', '2020-10-29 16:15:38');
--> statement-breakpoint
INSERT INTO news_posts (id, slug, title, body, author_name, tags, published_at, created_at, updated_at) VALUES ('6522bdfe-f7a7-4d0b-994d-dcd496414bac', 'view-counts-psyarxiv-preprints', 'View counts on PsyArXiv preprints', 'An update to the OSF preprints infrastructure means that **view counts** are now displaying for preprints alongside **download counts** as of March 17, 2022.

Please note, view count data has been collected only since November 28, 2018. Preprints posted prior to this date have incomplete view count data.

Update \[May 5, 2022\]: In some instances, current download counts may have decreased when compared to downloads observed prior to March 17, 2022. Currently, only views and downloads on or after January 1, 2019 are displayed, so older preprints may have observed a drop in download count. This is due to instability in download data prior to January 1, 2019. Updates in late 2022 may cause further adjustments to view and download counts as data is migrated to a newer, more reliable analytics system.', 'Katie Corker', '[]', '2022-03-17 16:41:38', '2022-03-17 16:41:38', '2022-05-05 17:27:55');
--> statement-breakpoint
INSERT INTO news_posts (id, slug, title, body, author_name, tags, published_at, created_at, updated_at) VALUES ('24497e9f-ac38-4a86-93f7-71a13a519b16', 'financial-support-for-psyarxiv', 'Financial support for PsyArXiv', '[Center for Open Science](https://www.cos.io/) have secured a major funding commitment, until the end of 2025, which will support your favourite [OSF preprint](https://osf.io/preprints) servers – including PsyArXiv. It’s a big win for keeping the lights on at PsyArXiv, and continuing the mission to bring about a new age for the dissemination and discovery of scholarship in psychological science.

The funding comes from the Ivy Plus Libraries Confederation (IPLC), and since here at PsyArXiv we believe in full and proper credit, let’s list of the “13 sovereign academic libraries” which make up the IPLC partners: Brown University, the University of Chicago, Columbia University, Cornell University, Dartmouth College, Duke University, Harvard University, Johns Hopkins University, the Massachusetts Institute of Technology, the University of Pennsylvania, Princeton University, Stanford University, and Yale University.

Heroes!

Here’s a quote from the IPLC Directors which we fully endorse:

> “As representatives of some of the most well-resourced libraries in the country, we are committed to using our resources to promote public access to all research, not just the research our scholars produce&amp;.Investing in infrastructure and services that are directly aligned with the research mission are critical to laying the foundation for a more open and equitable system of research that will result in better, faster answers to the problems of our time.”

Read more in the original news item: 2024-03-18: “[Support for OSF Preprint Infrastructure and Community Servers](https://ivpluslibraries.org/2024/03/support-for-osf-preprint-infrastructure-and-community-servers/)“', 'Tom Stafford', '["funding","news"]', '2024-05-24 15:33:20', '2024-05-24 15:33:20', '2024-05-30 17:38:07');
--> statement-breakpoint
INSERT INTO news_posts (id, slug, title, body, author_name, tags, published_at, created_at, updated_at) VALUES ('89c1fa1f-8d2e-4a1d-bd6e-cc672d4898d5', 'public-engagement-and-outreach-sept-2024', 'Public Engagement and Outreach: Sept 2024', 'Today marked the inaugural meeting of the PsyArxix public engagement and outreach subcommittee. Together, myself (Tom Stafford, UK), Shruti Bora (IN) and Matti Vuorre (NL) met and discussed how to promote the awareness and use of PsyArxiv.

Two areas we discussed focusing on were:

1. Possible overlays for PsyArxiv, to enhance discoverability and discussion of preprints
2. Outreach in low-resource research environments in, e.g., India, where PsyArxiv has strong potential to add value.

Stay tuned for updates, and if you’d like to help with engagement and outreach around preprints, please get in touch', 'Tom Stafford', '[]', '2024-09-17 11:39:13', '2024-09-17 11:39:13', '2024-09-17 11:39:13');
--> statement-breakpoint
INSERT INTO news_posts (id, slug, title, body, author_name, tags, published_at, created_at, updated_at) VALUES ('8bd9a2e1-398d-4d58-90c4-8241a2c931b5', 'receiving-updates-from-the-blog', 'Receiving updates from the blog', 'This is just a note about receiving updates from the blog. WordPress allows subscribers, but for administrative reasons we need to turn this function off. If you subscribed to the blog several years ago and still rely on this function you’ll need to pick another way to receive updates (sorry!).

If you’re new, there are a few ways to receive updates:

- RSS: The link to our feed is [https://blog.psyarxiv.com/feed/](https://blog.psyarxiv.com/feed/) (and at the bottom of the left bar). Read more about RSS here [aboutfeeds.com](https://aboutfeeds.com/)  
- ActivityPub: You can follow the blog on the fediverse (e.g. mastodon, bluesky) here [@blog@blog.psyarxiv.com](http://@blog@blog.psyarxiv.com) (note, this is different from the awesome feed of new preprints at [@PsyArXivBot@botsin.space](http://@PsyArXivBot@botsin.space))  
- Remember to come back and visit [blog.psyarxiv.com/](https://blog.psyarxiv.com/). Probably least reliable, but you could combine with [followthatpage.com/](https://www.followthatpage.com/) or a similar service', 'Tom Stafford', '[]', '2024-11-11 11:36:54', '2024-11-11 11:36:54', '2024-11-11 11:36:56');
--> statement-breakpoint
INSERT INTO news_posts (id, slug, title, body, author_name, tags, published_at, created_at, updated_at) VALUES ('12148d00-b146-4ab1-8387-ba33cd733d2a', 'psyarxiv-has-a-new-streamlined-preprint-submission-workflow', 'PsyArXiv has a new streamlined preprint submission workflow', 'We’re excited to announce a new workflow for submitting preprints to PsyArXiv. This revision brings a unified submission workflow across the OSF preprint services and hopefully makes it easier for users to submit and edit their preprints.  
To get started head over to [PsyArXiv](https://osf.io/preprints/psyarxiv) and hit “Submit a preprint”.

![](/images/news/2024-11-image-2-1024x453.png)

This takes you to the new submission interface, introduced in more detail in [this OSF support article](https://help.osf.io/article/177-upload-a-preprint) (which also shows how to begin the workflow from the main [OSF Preprints](https://osf.io/preprints) page). First, enter your manuscript’s Title and Abstract:

![](/images/news/2024-11-image-3-1024x437.png)

After this, clicking on “Next” (button [#3](https://blog.psyarxiv.com/tag/3/) above) will take you through the rest of the workflow, whose steps are indicated on the left, above.

Please see the [OSF support article](https://help.osf.io/article/177-upload-a-preprint) for a complete walkthrough of the submission workflow. As always, you’ll find a “Contact Us” button over there for any further questions and feedback you might have.', 'Matti Vuorre', '["news"]', '2024-12-02 05:38:51', '2024-12-02 05:38:51', '2024-12-02 05:39:32');
--> statement-breakpoint
INSERT INTO news_posts (id, slug, title, body, author_name, tags, published_at, created_at, updated_at) VALUES ('b72d5c8b-d6a9-40ae-9213-efab95c9590e', 'member-institutions-hero-institutions', 'Member institutions = hero institutions', 'Look at this parade of hero institutions, members of PsyArXiv who make a financial contribution to keep our preprint server running, free to upload and download, for everyone, worldwide and forever:

![](/images/news/2025-03-screenshot-2025-03-10-at-10.12.43-e2-80-afam.png)

So thank you:

- Carnegie Mellon University
- Max Planck Digital Libraries
- Oregon State University
- Rice University
- University of Arizona
- University of Bern
- University of Leiden
- University of Melbourne
- University of Minnesota
- University of Oregon
- University of Sheffield
- University of Victoria
- Utrecht University
- Tufts University

for all your support!

We list our members on the PsyArXiv landing page. If you think your institution could join them, please get in touch. Contact details and more at [https://osf.io/preprints/psyarxiv](https://osf.io/preprints/psyarxiv)', 'Tom Stafford', '[]', '2025-01-03 17:08:26', '2025-01-03 17:08:26', '2025-03-10 14:14:10');
--> statement-breakpoint
INSERT INTO news_posts (id, slug, title, body, author_name, tags, published_at, created_at, updated_at) VALUES ('312c9e82-174e-4003-9c17-d6d491924c66', 'when-should-i-preprint-my-work', 'When should I preprint my work?', 'People often come up to me and say, “Dermot, do you have the money now?”\* But other times they will come up to me and ask “Dermot, when should I preprint my work?” This is a great question, and the general answer is, “whenever it suits you best”.  The important thing is that your work is out there, unpaywalled, and accessible to the world. So the specific timing might be more down to individual preferences, journal policies (like time-limited embargos), or some other factors.

But, by and large, there is nothing to stop you preprinting your own work, and at a time of your choosing.  There may be exceptions, but they will represent a tiny minority of cases. [Here’s](https://osf.io/preprints/osf/m4zyh_v1) a nice introduction to preprinting – that covers motivations and advice for how to get started with preprinting your work.

So when and why do people decide to preprint? Let’s look briefly at different stages of the publication cycle and think why you might want to preprint your work at each point.

#### *At the draft stage?*

You can preprint your work before or after your first submission to a journal to get your fully-formed ideas out in the world as soon as possible, with a [DOI](https://en.wikipedia.org/wiki/Digital_object_identifier), and time-stamped confirmation! It provides opportunities for early feedback, increased exposure, and let’s you claim precedence for your ideas.

#### *After a round of reviews?*

When you’ve revised a paper, you can preprint what is likely to be an almost final version that you know has had peer feedback. So, it’s still being released well before it appears “in print”, but with the knowledge that you’ve had input from your peers.

#### *When it’s been accepted for publication?*

Although later in the publication process, preprinting at this point can still be months before a journal version appears online, so it’s still really worthwhile doing it. And preprinting at this stage perhaps gives authors added confidence, knowing it’s been formally accepted and having gone through a full peer-review process.

#### *Post-publication?*

Even if your paper has been published, you can still “Preprint” (or [postprint](https://en.wikipedia.org/wiki/Postprint)) your non-formatted manuscript version. This has the advantage that your work will remain freely accessible through “[green open access](https://nuim.libguides.com/openaccess/OpenAccess#:~:text=Green%20Open%20Access%2D%20(self%2D,those%20which%20allow%20self%2Darchiving.)”, even if the journal version is behind a paywall. An added bonus is that you don’t have to pay exorbitant fees to a publisher to make your work open access.

I think that more important than *when* you preprint, is that you *do* preprint, making your work open and accessible to all. If you’re looking for a place to preprint your work, there are lots of options from very general repositories like [Zenodo](https://zenodo.org/) or [OSF Preprints](https://osf.io/preprints), discipline-specific ones like the [PsyArXiv](https://osf.io/preprints/psyarxiv), [ArXiV](https://arxiv.org/), [BodoArXiv](https://osf.io/preprints/bodoarxiv), or [AgriArXiv](https://www.cabidigitallibrary.org/journal/agrirxiv) (see [here](https://osf.io/preprints) for lots more preprint communities), or even region-specific repositories like [AfricArXiv](https://africarxiv.ubuntunet.net/). So, if you haven’t preprinted before, make this the year that you do!

*Dermot Lynott is an Associate Professor at Maynooth University, and the current chair of the PsyArXiv Scientific Advisory Board.*

\* I think I originally heard Dylan Moran make this joke, so thank you Dylan!', 'Dermot Lynott', '["green open access","open access","open research","open science","preprint","publishing"]', '2025-03-18 12:09:43', '2025-03-18 12:09:43', '2025-03-19 15:46:19');
--> statement-breakpoint
INSERT INTO news_posts (id, slug, title, body, author_name, tags, published_at, created_at, updated_at) VALUES ('dce588b4-b5dc-4c8c-b7fd-3ce9c33ece7d', 'new-to-psyarxiv-doi-versioning', 'New to PsyArXiv: DOI Versioning', 'You might have noticed some changes in how your preprints are appearing on PsyArXiv, and wondered “what the hell is going on?” The big change is that the Center for Open Science/Open Science Framework has implemented DOI (Digital Object Identifier) versioning for all of their preprint communities, including PsyArXiv. This means that every time you upload a new version of your preprint manuscript, it will be given a new DOI. It also means that URLs for papers will have a suffix like \_V1 or \_V2 after the unique OSF preprint identifier. You will still be able to view current and previous versions in the same way that you have previously, and the system (via [Crossref](https://www.crossref.org/)) knows that each of these versions are linked. 

In practice, what does this mean for you when you’re uploading a preprint? For PsyArXiv, it won’t make much of a difference at all. You’ll still be able to upload your preprints in the same way, and upload updated versions when you need to. The only difference is that any new manuscript versions will have a different DOI to the original version.  If you are only making a change to the manuscript metadata, that won’t lead to a new DOI being minted. 

Because PsyArXiv uses a post-moderation approach, any submitted preprints will still go live immediately, and will then later go through a moderation process by our moderation team. 

DOI versioning may have an impact on your current use if you need to withdraw a preprint from PsyArXiv. For example, you might find yourself submitting to a journal that does not permit preprinting (\*I guess these still exist somewhere?). When you submit a withdrawal request, it will relate to a specific version. So, if you need to ensure that all versions of a preprint are removed, you’ll need to communicate this request to PsyArXiv (e.g., submitting a withdrawal request for each version) or COS support. 

If DOI versioning isn’t going to make things different for users, you might wonder why you’d want to have different DOIs for different versions of a preprint. Well, having DOI versioning has been recommended by Crossref’s Preprint Metadata Advisory Group (see [here](https://www.crossref.org/pdfs/preprint-ag-recommendations-2022-07.pdf):, Section 5.2.2 in particular), and is seen as best practice that supports an open peer review model to track review feedback and changes to the paper over time. For example, you could have an [overlay journal](https://en.wikipedia.org/wiki/Overlay_journal) that could use DOI versioning to track original submissions, an updated version in response to reviewer comments, and a final version accepted for publication. Another advantage is that translations of articles can have their own DOI, and different translated versions can be linked using appropriate meta-data. So, all in all, DOI versioning allows for more flexibility and opens up new possibilities for communities in terms of open reviewing. 

If you’d like a little more detail on creating a new article version, take a look at the OSF’s help guide [here](https://help.osf.io/article/673-update-a-new-version-of-a-preprint), and [here](https://www.cos.io/blog/doi-versioning-and-metaror) for some more information on how DOI versioning relates to new approaches to peer review. 

I hope the above information is useful – Happy preprinting!

*[Dermot Lynott](https://www.maynoothuniversity.ie/people/dermot-lynott) is an Associate Professor at Maynooth University, and the current chair of the PsyArXiv Scientific Advisory Board.*', 'Dermot Lynott', '["DOI","open access","open research","open science","preprints","versioning"]', '2025-04-16 15:49:59', '2025-04-16 15:49:59', '2025-04-16 15:50:00');
--> statement-breakpoint
INSERT INTO news_posts (id, slug, title, body, author_name, tags, published_at, created_at, updated_at) VALUES ('0d961277-e6e0-47c5-8905-601ae87f9680', 'changes-to-moderation-at-psyarxiv-preprints', 'Changes to Moderation at PsyArXiv Preprints', 'As you may be aware, a large number of previously-public preprints posted on PsyArXiv have become inaccessible in the past 24 hours. We know this is disruptive to many people and organizations who rely on PsyArXiv preprints, and that it is frustrating to have little information about what is happening. Please read on for further information on what happened and when you can expect the service to resume operating normally.

**What happened?**

As you may be aware, PsyArXiv has been receiving an influx of low-quality submissions, and the rate of these submissions has increased substantially in the last few weeks. This influx has made it necessary to transition PsyArXiv from a post-moderation system (where submitted preprints were immediately publicly available, but still marked as “pending” until moderation) to a pre-moderation system (where preprints are not available until after moderation). 

The publication of inappropriate submissions in PsyArXiv is problematic for a few reasons. First, once submissions are published, they receive a DOI, which means PsyArXiv and the related page remains accessible permanently. This is true even if the submission is subsequently withdrawn. Although withdrawn files are removed, a DOI will already have been minted (and paid for), and hosting the related webpage will continue to consume resources. When this was happening only occasionally, post-moderation was a reasonable alternative; now that the rate of problematic submissions has increased, it is no longer viable. Second, these submissions can take a while to be moderated, and while they stay up, they degrade the reputation of PsyArXiv. The move to pre-moderation has successfully contained these issues, and we’re beginning to see a decline in these types of submissions.

A consequence of the move to pre-moderation is that any existing but unmoderated submissions, which were previously publicly available, are now inaccessible to the public. Normally this would not be an issue, as moderation is supposed to take about 24-72 hours. However, because PsyArXiv was using post-moderation, not enough emphasis was placed in making moderation as speedy as would be required in a pre-moderation system. PsyArXiv (and moderation in particular) is run entirely by volunteers, and correctly allocating what few resources we have is sometimes a gamble. In this case, we were not able to anticipate that we would need to move to pre-moderation fast enough, and were not able to clear the significant backlog of unmoderated submissions before making this change, for which we apologize.

**What happens next?**

The PsyArXiv Team is working around the clock to get through the moderation backlog and return PsyArXiv to its full functionality. We are currently scaling up our moderation team to be able to clear the existing backlog as quickly as possible. Unmoderated preprints are being handled in a semi-random order by volunteers, and we expect the current backlog to be cleared in 3-4 weeks. Unfortunately, this means that your previously-public preprint may become accessible again tomorrow, or in 3-4 weeks, but most likely, at some point in between.

We understand how frustrating that can be – many people, if not everyone, in the PsyArXiv team have also had many of their preprints become inaccessible. We ask for your patience, and please know we all care deeply about keeping PsyArXiv functioning at its best. 

If you would like to sign up to become a PsyArXiv moderator, now or in the future, [here is the link for that](https://forms.gle/FbB1gWNgACoCbv9m6). 

If there is a specific preprint that you urgently need to be made available for a specific reason, please email [psyarxiv@improvingpsych.org](mailto:psyarxiv@improvingpsych.org) with the subject line “Urgent Moderation Request” and include the link, DOI, or the OSF identifier to your preprint (e.g., ab3de\_v1) and a brief explanation for your request. Please remember that moderating specific preprints takes longer than just moving through the moderation queue, so we request that you only do this if it’s really necessary.

Thank you again for your patience,

The PsyArXiv Team', 'Katie Corker', '[]', '2025-08-20 21:48:07', '2025-08-20 21:48:07', '2025-08-20 21:48:09');
--> statement-breakpoint
INSERT INTO news_posts (id, slug, title, body, author_name, tags, published_at, created_at, updated_at) VALUES ('eaef7b01-4684-4453-9ec8-9ccbaf749b10', 'update-to-psyarxiv-policies', 'Update to PsyArXiv Policies', 'PsyArXiv is updating its policies to formalize the guidelines that had already been in place. These policies clarify what types of contributions are appropriate to submit to PsyArXiv, and spell out the requirements for submitted preprints so moderators can swiftly approve them.

Since its inception, PsyArXiv has operated in a post-moderation system with informal policies and guidelines to help authors improve their contributions to our server. However, the recent increase in the volume of low-quality and out-of-scope contributions to PsyArXiv has precipitated a need for [changes to how PsyArXiv moderates its preprints](https://blog.psyarxiv.com/2025/08/20/changes-to-moderation-at-psyarxiv-preprints/). Since August 19, 2025, PsyArXiv has moved to a pre-moderation workflow, meaning that submitted preprints will not be publicly available until they have been approved by the moderation team. Once activities have normalized, we expect moderation to take 24-72 hours. 

[**You can find our updated policies here.**](https://blog.psyarxiv.com/about-psyarxiv/)', 'SIPS', '[]', '2025-09-03 14:39:07', '2025-09-03 14:39:07', '2025-09-03 14:39:09');
--> statement-breakpoint
INSERT INTO news_posts (id, slug, title, body, author_name, tags, published_at, created_at, updated_at) VALUES ('88e691b3-63c6-46d2-bb3c-bf35587607a4', 'psyarxiv-returns-to-normal-operations', 'PsyArXiv Returns to Normal Operations', 'Thanks to PsyArXiv’s amazing team of 100+ moderators, all preprints meeting [PsyArXiv’s requirements](https://blog.psyarxiv.com/about-psyarxiv/#requirements) have now been approved! Thank you to everyone who volunteered and worked tirelessly over the past 3 weeks to get the situation under control. This was a true community effort, and a testament to the value our community sees in PsyArXiv.

We have now resumed normal operations, which means you can expect any newly posted or edited preprint to be moderated within 24-72 hours of submission. If you post a new preprint (or create a new version of an existing preprint), please be sure to [follow the policies](https://blog.psyarxiv.com/about-psyarxiv/) to ensure a smooth moderation process.

If your existing preprint is still pending moderation, it is likely that a moderator found an issue which will require an update before it can be approved. The most common issues are a mismatch between the information listed on the paper (e.g., title, author names, author order) and the preprint metadata (the information that is entered into the PsyArXiv system). You can speed up the approval of any preprints with these issues by [editing the preprint file and/or preprint metadata](https://help.osf.io/article/180-edit-your-preprint) to comply with [PsyArXiv’s requirements](https://blog.psyarxiv.com/about-psyarxiv/#requirements).', 'SIPS', '["news","preprints"]', '2025-09-18 08:21:39', '2025-09-18 08:21:39', '2025-09-18 17:23:26');
--> statement-breakpoint
INSERT INTO news_posts (id, slug, title, body, author_name, tags, published_at, created_at, updated_at) VALUES ('8fb87654-bc81-4325-b1cf-bd5375e70332', 'discovering-research-from-psyarxiv', 'Discovering research from PsyArXiv', 'When you share a preprint in PsyArXiv it becomes available for a worldwide audience to read, share, and cite. Readers may access your work via its DOI, by searching the PsyArXiv site, or by discovering it in one of the many other platforms that index content from PsyArXiv. 

Some of the major sources where readers can discover content from PsyArXiv include:

- [Google](https://www.google.com) and [Google Scholar](https://scholar.google.com/)
- [Europe PMC](https://europepmc.org/) (Note that [PubMed Central](https://pmc.ncbi.nlm.nih.gov/) (PMC) does not currently index PsyArXiv content)
- [OpenAlex](https://openalex.org/)
- [Dimensions](https://www.dimensions.ai/products/all-products/dimensions-free-version/)
- [The Lens](https://www.lens.org/)
- [Core](https://core.ac.uk/)
- [OSF Preprints](https://osf.io/preprints) – an aggregated search of all preprint servers hosted by OSF, including PsyArXiv
- [Crossref Metadata Search](https://search.crossref.org/)
- [ORCID](https://orcid.org/) – if you associate your preprint with your ORCID, it will automatically appear in your profile
- [Clarivate Preprint Citation Index](https://clarivate.com/academia-government/scientific-and-academic-research/research-discovery-and-referencing/web-of-science/preprint-citation-index/)

This list will likely grow in the future as preprints are increasingly incorporated into discovery tools. For example, [Scopus](https://service.elsevier.com/app/answers/detail/a_id/31630/supporthub/scopus/kw/preprint/) began indexing preprints from selected sources in 2023, although it currently does not index content from PsyArXiv.

Andrea Schuler

*Andrea Schuler is the Head of Open Scholarship &amp; Research Data at Tisch Library, Tufts University, and a member of the PsyArXiv Member Advisory Board.*', 'Matti Vuorre', '["open access","preprints"]', '2025-11-10 08:50:44', '2025-11-10 08:50:44', '2025-11-24 12:54:40');
--> statement-breakpoint
INSERT INTO news_posts (id, slug, title, body, author_name, tags, published_at, created_at, updated_at) VALUES ('e712d67e-fc30-4010-9689-6e515b35cc23', 'how-to-search-for-psyarxiv-preprints-on-the-osf-platform', 'How to search for PsyArXiv preprints on the OSF platform', 'PsyArXiv is hosted on the Open Science Framework (OSF) platform, and over the years their interface and search syntax has changed. Guidance on how to search is a snapshot in time. Presently, the search functionality allows users to tailor a search strategy to strive for recall or precision. Users could go directly to the [PsyArXiv](https://osf.io/preprints/psyarxiv/) repository or search all [OSF hosted preprints](https://osf.io/preprints/discover) and (if desired) limit to PsyArXiv as a provider. 

Some functions that could be used by searchers include boolean operators, nesting, truncation, fuzzy matching, phrasing, and filtering (post-query refinement). These functions are described in the table below.


| **Function**   | **Description**                                                                                                                                            | **OSF Functionality**\*                                                                                                  | **Examples**                                                                                                                                                                                                                                                                                                                 |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Boolean search | Using AND, OR, NOT in compound queries                                                                                                                     | + serves as the AND operator; \| (pipe or vertical bar) serves as the OR operator; – (hyphen) serves as the NOT operator | resilience + anxiety; biomarker \| biological marker; ASD – Acute Stress Disorder                                                                                                                                                                                                                                            |
| Nesting        | Facilitates order of operations with compound queries                                                                                                      | () Parentheses                                                                                                           | (biomarker \| biological marker) + violence                                                                                                                                                                                                                                                                                  |
| Truncation     | Facilitates retrieving variations of a term. E.g., search\* yields results containing the terms *search*, *searcher, searchers, searches*, and *searching* | \* (asterisk)                                                                                                            | violen\*                                                                                                                                                                                                                                                                                                                     |
| Fuzzy matching | Facilitates broader word matching, which is useful for spelling variations like color/colour and misspellings                                              | \~ (tilde) with or without a number signifying total number of different characters                                      | Eating behavior\~1                                                                                                                                                                                                                                                                                                           |
| Phrasing       | Searching with exact terms in a desired order                                                                                                              | ” (straight quotation marks surrounding desired terms)                                                                   | “Acute Stress Disorder”                                                                                                                                                                                                                                                                                                      |
| Filtering      | Post-query refinement                                                                                                                                      | Left menu on search results page to facilitate query refinement                                                          | – Creator (Author)- Date created (YYYY)- Subject (Child Psychology)- License (e.g., CC-BY)- Provider (repository)- Institution (but only if institution is an OSF member institution- Additional filters (Indicates that results have related OSF deposited resources) (e.g., preregistration, data, supplemental materials) |


*\* OSF Functionality last checked in January 2026.*

OSF has more information on their current search syntax available on the following webpage: [https://help.osf.io/article/588-getting-started-with-osf-search#Refine-Results-Using-Special-Search-Syntax-YbtIb](https://help.osf.io/article/588-getting-started-with-osf-search#Refine-Results-Using-Special-Search-Syntax-YbtIb)

As mentioned above, search guidance on a given platform is often a snapshot in time. Platforms make changes, and ideally those changes are well documented so users can make search strategy adjustments. Some librarians are committed to monitoring syntax changes, and the OSF platform is included in this syntax table: [https://lib.uvic.ca/preprintsearchsyntax](https://lib.uvic.ca/preprintsearchsyntax) (Premji &amp; Riegelman, 2026).

Amy Riegelman  
*Amy Riegelman is a Social Sciences and Evidence Synthesis Librarian at University of Minnesota and a member of the PsyArXiv Member Advisory Board.*', 'Matti Vuorre', '["preprints","search"]', '2026-01-27 08:52:08', '2026-01-27 08:52:08', '2026-01-27 08:52:09');
--> statement-breakpoint
INSERT INTO news_posts (id, slug, title, body, author_name, tags, published_at, created_at, updated_at) VALUES ('0416ea26-9767-402d-a4b1-a65f9956d216', 'updates-to-psyarxiv-moderation-policies', 'Updates to PsyArXiv moderation policies', 'Every preprint submitted to PsyArXiv is viewed by a member of the PsyArXiv moderation team to ensure that PsyArXiv continues to contribute to the integrity of the scientific record. To ensure that we are able to continue delivering the best possible experience for our readers and users in face of a rapidly increasing submission volume, we have adopted the following changes to our moderation policies.

From March 2026, moderators have added additional checks to ensure that authors have complied with all the terms of service for PsyArXiv. Moderators will also use authors’ past publication record to establish scholarly expertise for formats such as reviews, case studies, opinion pieces, etc. or topics where moderators have less experience, such as theories of consciousness, linguistics, philosophy, psychiatry, computational theory, etc. Such formats and topics require more specialist knowledge to establish whether they are in scope as scientific psychology, and what their scholarly contribution represents; hence, submissions cannot be evaluated by moderators in only a few minutes, and we rely on established scholarship to inform decisions. Submissions also need to be complete enough that they represent an independent contribution to the field of psychology, so slide decks and working papers presented as notes or research proposals or with incomplete methods will no longer be accepted into the archive, as they also require more than a few minutes to evaluate. We encourage authors to use OSF projects to record and version work-in-progress. However, PsyArXiv continues to accept stage 1 registered reports, where they pass standard checks for well-crafted registered reports. 

Authors can help by clearly stating their affiliations on the first page; ensuring that all metadata (title, authors and abstract) match the submission exactly; by including a contact e-mail address; adding author notes with ORCIDs and funding information; and for submissions presenting primary or secondary data, details of the institutional review board record at the start also speed up moderation. For student work contributing submissions with primary data, we encourage adding supervisors as co-authors with their permission and adding a CRediT statement. Where authors feel that their submission meets all the criteria but was still rejected, they can appeal moderator decisions, and the moderation supervision team will give the submission further consideration.

Please refer to PsyArXiv’s policies page ([https://blog.psyarxiv.com/about-psyarxiv/](https://blog.psyarxiv.com/about-psyarxiv/)) and frequently asked questions ([https://blog.psyarxiv.com/faq-frequently-asked-questions/](https://blog.psyarxiv.com/faq-frequently-asked-questions/)) for more information about the moderation process and how to appeal.

We are always looking for volunteers to join the moderation team. If you are interested, please reach out via [psyarxiv@improvingpsych.org](mailto:psyarxiv@improvingpsych.org).

Thank you to everyone contributing to PsyArXiv  
– The PsyArXiv team', 'Matti Vuorre', '["moderation","news","preprints"]', '2026-03-23 14:02:25', '2026-03-23 14:02:25', '2026-03-23 14:02:25');
--> statement-breakpoint
INSERT INTO news_posts (id, slug, title, body, author_name, tags, published_at, created_at, updated_at) VALUES ('35f87b77-e67b-43ed-9c46-a190e43d2828', 'ongoing-technical-issue-with-osf-platform-leads-to-temporary-changes-in-psyarxiv-moderation', 'Update: PsyArXiv Now Returning to Normal Operations', 'The ongoing technical issue with the OSF platform which had led to the temporary changes in PsyArXiv moderation described below have now been fixed. We expect any delayed papers will be handled by May 15. Thank you for your patience.

===

Due to an issue with OSF, PsyArXiv is currently only able to “accept” manuscripts. If papers need to be revised before acceptance – for instance, due to not meeting our server’s policies ([https://blog.psyarxiv.com/about-psyarxiv/](https://blog.psyarxiv.com/about-psyarxiv/)), we will hold them in our queue until the OSF implements a fix.

We currently expect a fix the week of May 4, and we will update our status as we get more information on a timeline.', 'SIPS', '[]', '2026-05-01 16:43:20', '2026-05-01 16:43:20', '2026-05-08 17:22:31');
--> statement-breakpoint
INSERT INTO news_posts (id, slug, title, body, author_name, tags, published_at, created_at, updated_at) VALUES ('ade152f8-6d22-4497-afd1-d48ffb213c16', 'what-researchers-need-to-know-about-psyarxiv-given-upcoming-changes-to-osf-projects', 'What Researchers Need to Know about PsyArXiv Given Upcoming Changes to OSF Projects', 'In just a few short days (August 15th, 2026), PsyArXiv – the community preprint server for psychology – turns 10! 🥳 Over the past decade, our community has published over 58,000 preprints, allowing researchers and the public timely and open access to scientific works. We are delighted to see the strong uptake of the service by psychologists, and we want to take this opportunity to express SIPS’ strong commitment to a vibrant and growing preprint ecosystem. 

The Center for Open Science (COS) has recently [announced](https://www.cos.io/osf-changes) their decision to phase out OSF Projects, a tool where researchers could post their data, code, and materials to make them openly accessible. OSF Projects has been used by tens of thousands of psychologists to make their research more open and transparent, and its loss is greatly felt by our community.

Given this news, SIPS wants to share how we are approaching our support of open infrastructure, specifically with respect to PsyArXiv, which is maintained by SIPS and currently hosted on the OSF. Below, we provide answers to anticipated questions that the community will have about PsyArXiv.

FAQs about PsyArXiv

1. Do the changes with OSF Projects affect PsyArXiv?

Changes with OSF Projects do not impact posting preprints on PsyArXiv. However, after the OSF Projects phase-out period concludes, users will no longer be able to connect an OSF Project with a PsyArXiv preprint. Users will still have the option to link open data, code, and materials hosted elsewhere to their PsyArXiv preprints. 

2. Is PsyArXiv run by OSF or the Center for Open Science?

No. PsyArXiv is run and maintained by SIPS volunteers. A team of moderators oversee the daily operations of the service and handle about 100 submissions each day. Policy decisions are made by the PsyArXiv Scientific Advisory Board; Scientific Advisory Board members are approved by the SIPS Executive Committee.

3. Who owns PsyArXiv?

PsyArXiv operates under a [detailed governance structure](https://improvingpsych.org/committees/psyarxiv-steering-committee/), which is headed by its Scientific Advisory Board. SIPS is responsible for hosting the server and pays for costs associated with it via funds raised specifically for PsyArXiv from [member institutions](https://blog.psyarxiv.com/psyarxiv-member-institutions/) and generous donors. We post updates about the service and its policies to [our blog](https://blog.psyarxiv.com/about-psyarxiv/).

4. What platform does PsyArXiv currently use?

PsyArXiv is currently hosted on the Open Science Framework (OSF), which means authors use the OSF to upload preprints and readers go to the OSF website to download preprints. OSF-hosted preprint services are separate from OSF Projects; only OSF Projects is being impacted by the recent announcement.

5. Do PsyArXiv users need to worry about the preservation of their work or the future of the preprint service?

All preprints on PsyArXiv will continue to exist in perpetuity. Around 100 new papers are submitted to PsyArXiv each day, and volunteer moderators work hard to get submissions that meet our posting guidelines approved as quickly as possible. Once approved by a trained moderator, submissions receive a DOI and are maintained indefinitely. Volunteers from SIPS and PsyArXiv are continuously working to financially sustain the service through grants, memberships, and donations to ensure that PsyArXiv is an outlet for open psychological research products for many years to come.

6. How can I get involved with PsyArXiv or share my feedback?

You can reach the PsyArXiv team by email at [psyarxiv@improvingpsych.org](mailto:psyarxiv@improvingpsych.org) for general feedback on our preprint service. We would also be pleased to receive expressions of interest to join our team of moderators [at this form](https://docs.google.com/forms/d/e/1FAIpQLSfI0anu4deMUYbWW6MyiEje6G4CpRKREvVcnOuVXdkFWLMHjQ/viewform). If you are employed at an academic institution and would like someone from our fundraising team to inquire about your institution becoming a member, please reach out to [psyarxiv\_funding@improvingpsych.org](mailto:psyarxiv_funding@improvingpsych.org).', 'SIPS', '[]', '2026-08-11 14:30:00', '2026-08-11 14:30:00', '2026-08-06 17:46:04');
--> statement-breakpoint
INSERT INTO news_posts (id, slug, title, body, author_name, tags, published_at, created_at, updated_at) VALUES ('046e460e-4612-46ed-b79d-376604a80eae', 'preprints-where-they-fit-in-todays-public-access-policy-landscape', 'Preprints: Where They Fit in Today’s Public Access Policy Landscape', 'Preprints are widely recognized as an important part of the open access publishing ecosystem, but how do they fit into rapidly evolving public access policies from funders?

Although preprints typically do not satisfy public access requirements from funders, they remain an important and effective way of publishing research openly. In the absence of policies that mandate or incentivize preprint publishing, their adoption is largely shaped by discipline-specific research culture and the practical advantages offered by this form of publishing.

## Benefits of preprint publishing for researchers

- **Speed:** Preprint publishing is fast, especially when compared with traditional journals.
- **Citable outputs:** Preprint platforms, such as PsyArXiv, assign persistent identifiers like DOIs, making preprints fully citable.
- **Early credit:** Preprints help researchers, especially those early in their career, demonstrate productivity and establish precedence.
- **Improving access:** Posting a preprint increases accessibility by making an open access version of the work available.
- **Foundation for peer review:** Preprints provide an opportunity for early feedback and can be peer-reviewed through platforms such as [Review Commons](https://www.reviewcommons.org/) and [PREreview](https://prereview.org/).
- **Documentation and verification:** Versioning, timestamps, and persistent identifiers provide a transparent record of the publication.

Since disciplinary workflows and cultures play such an important role in preprints, it is important to have disciplinary preprint servers, such as PsyArXiv, that connect directly to their research communities and increase discoverability of the research.

## Preprints and public access policies in the United States

In the United States, the 2022 Nelson [memo](https://bidenwhitehouse.archives.gov/wp-content/uploads/2022/08/08-2022-OSTP-Public-Access-Memo.pdf) from the White House Office of Science and Technology Policy directed federal funding agencies to update their public access policies in order to improve the public’s access to taxpayer‑funded research. Over the past year, both the National Science Foundation and the NIH have updated their public access policies, and now require that peer‑reviewed publications be made freely and publicly available immediately upon publication, with no embargo, and in designated repositories. While posting a publicly accessible preprint on a server such as PsyArXiv does not satisfy these requirements, the policies do not prohibit researchers from publishing preprints. Private funders may have their own policies regarding preprint publishing.

## Preprints in European Union policy

In the European Union (EU), the central funding framework programs play a major role in the development of open science. Starting with the Seventh Framework Program (FP7, 2007-2013) and continuing in the Horizon 2020 program (2014-2020), the rules governing the publication of research results have steadily expanded. The current funding program, [Horizon Europe (2021-2027)](https://research-and-innovation.ec.europa.eu/funding/funding-opportunities/funding-programmes-and-open-calls/horizon-europe_en), requires open access publishing of findings from funded projects. However, this strict mandate (no embargos) only applies to the published version or the final peer-reviewed manuscript accepted for publication. This means that preprints that have not undergone peer-review do not, on their own, technically fulfill the requirements. However, preprints are explicitly mentioned and researchers are encouraged to openly publish them as a case of good scientific practice. 

The [European Commission (EC)](https://www.openaire.eu/how-to-comply-with-horizon-europe-mandate-for-publications) recommends “trusted repositories” for all forms of publication, and it’s interesting that arXiv is explicitly mentioned here as an example of such a platform. Those could either be explicitly certified or disciplinary-specific repositories commonly used and endorsed by the research communities. Such repositories should be recognised internationally. Not allowed in this context would be personal websites and databases, publisher websites, as well as cloud storage services. The EC also provides its own open access publishing venue where funded researchers across all disciplines can submit their publications with no author fees: [Open Research Europe (ORE)](https://open-research-europe.ec.europa.eu/). Their terms of use expressly state that “articles previously posted on a preprint server, such as arXiv, SSRN, BioRxiv, MedRxiv can be submitted for publication in ORE.” 

## Developments beyond the EU

From 2026 onwards, non-EU funding agencies are able to join ORE. Switzerland and Norway have taken this opportunity and their higher education institutions will be able to benefit from the diamond open access platform soon. Like the EU and the United States, Switzerland, the UK and Norway require articles from funded projects to be published open access without delay. Among these three countries, only the UK Research and Innovation open access policy mentions and explicitly encourages preprints while clarifying at the same time that preprints are not within the scope of the policy.  

Martin Boosen  
*Martin Boosen is Repository Manager for MPG.PuRe at Max Planck Information and Technology and Member of the PsyArXiv Member Advisory Board.*

Melanie Gainey  
*Melanie Gainey is a STEM Librarian and Director of the Open Science Program at Carnegie Mellon University and Chair of the PsyArXiv Member Advisory Board.*

Christine Krebs  
*Christine Krebs is Data Steward in the Open Science Team of the University Library of Bern and Member of the PsyArXiv Member Advisory Board.*', 'Matti Vuorre', '["open access","preprints"]', '2026-08-13 13:57:36', '2026-08-13 13:57:36', '2026-08-13 13:57:38');
--> statement-breakpoint
INSERT INTO news_posts (id, slug, title, body, author_name, tags, published_at, created_at, updated_at) VALUES ('128b48df-e400-4aef-970e-baedd2b11a95', 'psyarxiv-migration-faqs', 'PsyArXiv Migration FAQs', 'Recently, PsyArXiv [announced](https://blog.psyarxiv.com/2026/11/02/psyarxiv-is-moving-to-a-new-platform/) the move to a new technical host. In anticipation of questions from the community about the migration and what it means for their preprints, we – the team at PsyArXiv – have prepared responses to a number of FAQs we expect from our community.

## Questions about the new platform:

**What is the new PsyArXiv platform?**

PsyArXiv’s new technical platform is hosted by [Knowledge Futures](https://www.knowledgefutures.org/), a 501(c)(3) public charity building open infrastructure, including PubPub and Underlay. Knowledge Futures creates open-source, community-led, end-to-end publishing platforms for knowledge communities and they are familiar with building custom infrastructure for community preprint services like PsyArXiv.

**What did SIPS prioritize in the search for a new host?**

We set the following guiding principles in our search: a positive user experience (so that authors want to continue to submit their work to PsyArXiv), a streamlined submission workflow (so that moderators want to continue to volunteer their time to PsyArXiv), and a sustainable cost structure (so that PsyArXiv can exist far into the future). We also prioritized finding a host that shares SIPS’ values, particularly regarding a commitment to open science/open source.

**How did PsyArXiv select Knowledge Futures?**

Our leadership team had conversations with five potential hosts, many of whom created sandbox demos for us to trial. Across dozens of conversations with PsyArXiv stakeholders — including the Scientific Advisory Board, moderation team, high-use submitters, and librarians at member institutions — we compared pros and cons of these potential hosts. Knowledge Futures emerged as the best fit. Knowledge Futures is a 501(c)(3) public charity who share SIPS’s mission to make knowledge open, useful, and accessible, and they have extensive experience hosting preprint communities and building open-source codebases. Their team was willing and able to incorporate many new features that our users requested, including enhanced search syntax, an improved API, and streamlined moderation workflows. They also agreed to a “trial run” building a fully-functional prototype before SIPS had to commit to any permanent hosting agreement, which minimized risk. Finally, Knowledge Futures was able to keep the annual hosting costs low enough for SIPS to feel comfortable with the long-term financial sustainability of the service. 

**How did PsyArXiv evaluate the prototype?**

Dozens of PsyArXiv team members and external stakeholders evaluated the functionality of the five major service workflows – submission, moderation, appeals, withdrawals/removals, and search. People with different expertise evaluated niche aspects of the system, when needed; for example, a group of programmers examined the functionality of the API, and a team of librarians stress tested interoperability and search functionality. Our goal was to get as many eyes on the prototype as quickly as possible so we could decide whether or not to move forward, and the beta testers unanimously agreed to move forward with the full build.

**How will I login to PsyArXiv on the new platform?**

PsyArXiv users will log in to the new platform with a free Knowledge Futures account. You can log in via your OSF account, your ORCID iD, a Google account, or an email address. No account is needed to read or download preprints. Submitters will need an ORCID iD to post a new preprint, which helps us keep author metadata complete and accurate.

**How long should I expect moderation to take on the new platform?**

We do not expect any moderation delays on the new platform; all preprints will continue to be moderated within 24-72 hours. To maximize the likelihood of a swift moderation decision, please make sure that your submitted preprints follow all of [our guidelines](https://blog.psyarxiv.com/about-psyarxiv/#psyarxiv-policies), including complete and accurate metadata.

**What licenses will be available for my preprint on the new platform?**

PsyArXiv allows either CC0 1.0 or CC BY 4.0 licenses. All new PsyArXiv preprints (including updated versions of old preprints) must hold a license. Historically, the OSF platform allowed submitters to choose “no license” for their preprints, and we found that this option caused confusion around appropriate use of those papers. Therefore, we will disallow the “no license” option moving forward. Aligned with the Creative Commons legal code, existing CC0 1.0 and CC BY 4.0 licenses cannot be revoked. Authors who would like to change their old “no license” preprints to CC0 1.0 or CC BY 4.0 are able to do so.

**How can I update an existing preprint with a new version on the new platform?**

Once you are logged in, open your preprint or go to “My preprints” and select “Submit a new version.” New versions are moderated in the same way as new submissions, and each version receives its own DOI, so earlier versions remain available and citable. For preprints originally posted on the OSF, please connect your OSF account to Knowledge Futures first so that the preprint is linked to you.

**How can I claim my existing preprints on the new platform?**

Existing preprints are linked to your new account through your OSF account. If you log in with OSF credentials, or connect your OSF account from your account settings after logging in another way, all of the preprints you submitted on the OSF will be linked to your new Knowledge Futures account automatically. If any of your preprints are missing, or you posted them from more than one OSF account, please contact us at [psyarxiv@improvingpsych.org](mailto:psyarxiv@improvingpsych.org) with links to the missing preprints and we will link them for you.

**I noticed an error with my PsyArXiv preprint since it moved to the new platform. Who do I contact?**

Please email the PsyArXiv team at [psyarxiv@improvingpsych.org](mailto:psyarxiv@improvingpsych.org) with a link to the preprint and a brief description of the problem. Our team will correct the error or work with Knowledge Futures to resolve it.

**Will I be able to see existing view/download metrics on the new platform? How will view/download metrics work going forward?**

View and download counts from the OSF are not currently available to us. We are working to bring these historical metrics over so that they can be displayed alongside each preprint on the new platform. Going forward, the new platform will count views and downloads from launch.

## Questions about the move:

**When will the platform switch happen?**

The migration and full build-out of the Knowledge Futures site are ongoing. We expect to “flip the switch” to publicly transition to the new site sometime in late November 2026. We expect a complete transition by early December 2026. Please check out our blog for a more detailed timeline as we are able to share more specifics.

**What will happen to my preprints that I posted on PsyArXiv when it was hosted on OSF?**

All existing preprints will remain accessible via their existing URLs and DOIs. Old OSF links will simply redirect to a new location of the same preprint on the Knowledge Futures platform.

**Why did PsyArXiv decide to move?**

PsyArXiv has been hosted on the OSF since its inception in 2016. As the service grew in terms of users and submissions, we started experiencing increased technical complaints. Particularly over the past year, PsyArXiv has seen technical errors and significant downtime that sometimes derailed author submissions for days or weeks. We have also heard from users that they are having trouble uploading and updating their submissions, navigating the website interface, and searching relevant papers. We would like to alleviate these problems to make it easier and more desirable for users to share their work on PsyArXiv, hence the move.

**Does this move have anything to do with OSF sunsetting OSF Projects?**

As noted in [a previous blog post](https://blog.psyarxiv.com/2026/08/11/what-researchers-need-to-know-about-psyarxiv-given-upcoming-changes-to-osf-projects/), OSF’s decision to sunset OSF Projects did not directly impact posting preprints on PsyArXiv. Regardless of whether PsyArXiv moved or stayed, PsyArXiv users would no longer be able to connect an OSF Project with a PsyArXiv preprint. After the transition, users will have the option to link open data, code, and materials hosted elsewhere to their PsyArXiv preprints. 

## Questions about funding and money:

**What are PsyArXiv’s costs associated with hosting preprints?**

PsyArXiv pays hosting fees to our technical host (formerly OSF and, moving forward, Knowledge Futures) to maintain the open-source codebase and manage server space for tens of thousands of preprints, with almost 100 new submissions each day. For accepted papers, we pay Crossref a $0.20 fee to mint a DOI and allow that preprint to be cited. Sometimes, technical issues arise that are beyond our hosting contract, or we want to add a new feature that was not part of our initial agreement – in these cases, we pay an agreed upon rate for developer time to improve the site. All moderators volunteer their time and are not compensated for this work. SIPS also incurs some overhead costs to support the operation of the service. We commit to transparently disclosing these costs to our member institutions and our users in 2027 and beyond.

**How does PsyArXiv ensure adequate funding in the long-term?**

SIPS and PsyArXiv Scientific Advisory Board members are continuously working to financially sustain the service through grants, memberships, and donations to ensure that PsyArXiv is an outlet for open psychological research products for many years to come. We are grateful for a dedicated [group of member institutions](https://blog.psyarxiv.com/psyarxiv-member-institutions/) who pay annual member fees to ensure the service remains free for all end-users. If you are employed at an academic institution and would like someone from our fundraising team to inquire about your institution becoming a member, please reach out to Kailey Lawson, Chair of Fundraising, at psyarxiv\_[funding@improvingpsych.org](mailto:funding@improvingpsych.org).

**Do I need to worry about the availability of my preprints if PsyArXiv runs out of money?**

No. Although open-access tools like PsyArXiv are free to use, but not free to maintain, authors need not worry about the availability of their preprints. All preprints on PsyArXiv will continue to exist in perpetuity. PsyArXiv, via SIPS, has funds to cover hosting existing content very far into the future. We hope that our decision to bring costs down by moving to a new technical host with a more sustainable annual fee demonstrates to users that we are committed to ensuring long-term access. 

## Questions about PsyArXiv governance and ownership:

**How is PsyArXiv governed, in light of the move to a new platform?**

PsyArXiv continues to be owned and maintained by SIPS. Its [governance](https://improvingpsych.org/committees/psyarxiv-steering-committee/), including Scientific Advisory Board and Member Advisory Board, is unchanged. Only the platform on which PsyArXiv is hosted is changing.

**How can PsyArXiv decide to leave OSF – doesn’t OSF run PsyArXiv?** 

No. PsyArXiv is run and maintained by SIPS volunteers. A team of moderators oversee the daily operations of the service and currently handle about 100 submissions each day. Policy decisions are made by the PsyArXiv Scientific Advisory Board, whose members are approved by the SIPS Executive Committee. PsyArXiv has been hosted on the OSF platform since its inception in 2016, but their leadership is separate.

**Who owns PsyArXiv?**

PsyArXiv operates under a detailed governance structure, which is headed by its Scientific Advisory Board. SIPS is responsible for hosting the server and pays for costs associated with it via funds raised specifically for PsyArXiv from member institutions and generous donors. We post updates about the service and its policies to our blog, which is now housed directly on the PsyArXiv site.

**Who owns and maintains the PsyArXiv platform, codebase, data migration, and any future integrations?**

Knowledge Futures will maintain the codebase, data migration, and any future integrations – all of the code they produce for us is open-source. PsyArXiv public preprint data will be available to anyone via the API. PsyArXiv will own all of the data, including data about our submitters and submissions, and we have included in our contract that those data will never be sold, including to AI companies for training. Of course, much of the internet is regularly scraped by AI agents, and preprints hosted on PsyArXiv are vulnerable to this same scraping, but neither SIPS nor Knowledge Futures will ever be compensated by corporations for scraping. PsyArXiv will also continue to own all of our naming and branding. We will be taking over as stewards of all of our DOIs minted by Crossref. In the event of a dissolution of the partnership, PsyArXiv owns everything about the platform, including the data, DOIs, and domain names ([psyarxiv.org](http://psyarxiv.org) and its derivatives .com and .net). PsyArXiv users own their copyright to the content of their preprints, aligned with the licenses selected for their preprints during the submission process.

**Why should I use PsyArXiv rather than another preprint service?**

PsyArXiv is the community-led, open-source preprint service for psychological science. It is run by SIPS – a non-profit without ties to for-profit academic publishing – and will always be free to submit and download works. PsyArXiv’s scope is wide-reaching, with submissions that span authors, topics, geographic regions, and languages. All submissions are moderated by human volunteers with expertise in psychology before going live, balancing the accessibility that is core to preprints with quality/legitimacy of works desired by our readers. Our policies work to ensure the accuracy of metadata in DOIs associated with PsyArXiv preprints.

**How can I get involved with PsyArXiv or share my feedback?**

You can reach the PsyArXiv team by email at [psyarxiv@improvingpsych.org](mailto:psyarxiv@improvingpsych.org) for general feedback on our preprint service. We would also be pleased to receive expressions of interest to join our team of moderators [at this form](https://docs.google.com/forms/d/e/1FAIpQLSfI0anu4deMUYbWW6MyiEje6G4CpRKREvVcnOuVXdkFWLMHjQ/viewform). If you are employed at an academic institution and would like someone from our fundraising team to inquire about your institution becoming a member, please reach out to psyarxiv\_[funding@improvingpsych.org](mailto:funding@improvingpsych.org).', 'SIPS', '[]', '2026-11-02 15:00:00', '2026-11-02 15:00:00', '2026-11-02 14:58:20');
--> statement-breakpoint
INSERT INTO news_posts (id, slug, title, body, author_name, tags, published_at, created_at, updated_at) VALUES ('5f2f48a5-3f87-428f-922b-0ff7851e8c8b', 'psyarxiv-is-moving-to-a-new-platform', 'PsyArXiv is moving to a new platform!', 'The Society for the Improvement of Psychological Science (SIPS), the academic society that runs and maintains PsyArXiv, and the Center for Open Science (COS), the non-profit that runs and maintains the Open Science Framework (OSF), are writing jointly to share some updates about PsyArXiv’s platform. 

Since its inception in 2016, PsyArXiv – the community-led and volunteer-run preprint server for psychological science – has been hosted on the OSF. A decade ago, there were few places a community like SIPS could turn for the infrastructure to launch its own preprint service; OSF filled that gap and provided the technical foundation for PsyArXiv. This longstanding partnership between SIPS and COS allowed for tremendous growth in the adoption of preprints across psychology, with researchers posting over 55,000 freely-available works to date. SIPS and COS are delighted by psychologists’ willingness to openly share their cutting-edge work and honored that so many psychologists have chosen to do this via PsyArXiv. PsyArXiv is SIPS’s most impactful project to date, and SIPS retains a strong commitment to a vibrant and growing preprint ecosystem in psychological science.

To continue to realize this goal, SIPS is transitioning PsyArXiv from the OSF onto a new technical platform built by Knowledge Futures, a 501(c)(3) public charity building open infrastructure, including PubPub and Underlay. Knowledge Futures has extensive experience with open-source, community-led, end-to-end publishing platforms for knowledge communities and, like the COS, they share SIPS’s mission to make knowledge open, useful, and accessible.

This technical migration allows PsyArXiv to improve existing functionality for submission while adding exciting new features like enhanced search syntax, an improved API, and streamlined moderation workflows. SIPS will retain full control of decision making and policy generation for PsyArXiv, while the PsyArXiv Scientific Advisory Board will continue to handle submission and moderation, procure financial support from member institutions alongside supportive librarians on our Member Advisory Board, and outreach to the public. Knowledge Futures will take on the technical hosting responsibilities previously held by OSF, including maintaining a fully open-source codebase, minting DOIs via Crossref, building features to increase the operability of the service, and troubleshooting any challenges that arise in today’s ever-changing technical landscape.

SIPS, COS, and Knowledge Futures agree that this transition sets PsyArXiv up for many more years of sustainable growth, and we are working diligently to collaborate in ways that make the move as seamless as possible for users. A timeline for the migration is outlined below. The PsyArXiv team encourages anyone who is curious about the new platform, the decision to move, PsyArXiv funding and governance, and anything else related to this announcement to check out our [FAQs](https://blog.psyarxiv.com/2026/11/02/psyarxiv-migration-faqs/).

PsyArXiv Migration Timeline:

October 19, 2026: PsyArXiv stakeholders begin evaluating and stress testing a full prototype of the new Knowledge Futures-hosted site

November 2, 2026: SIPS and COS jointly announce the migration

Late November 2026: Backlog of PsyArXiv preprints and new PsyArXiv submissions take place on Knowledge Futures-hosted site; users are automatically redirected away from old OSF pages; DOIs are minted via Crossref on this new platform

Early December 2026: Migration is complete as any necessary technical troubleshooting continues

PsyArXiv users do not need to take any proactive steps during this transition – they can continue to use the service as normal. Preprint submission and viewing should proceed as expected, albeit with an adjusted interface on the new platform. ORCID iDs will start to be required to submit a new preprint, which will help keep author metadata complete and accurate. Moderation may temporarily slow in pace as volunteer moderators get used to moderating on the new platform, although we plan to continue to meet our 24-72 hour turnaround goal. All existing URLs will redirect users to the correct location of their preprints on the new service.', 'SIPS', '[]', '2026-11-02 15:01:00', '2026-11-02 15:01:00', '2026-11-02 15:02:44');
