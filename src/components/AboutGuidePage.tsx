import { ArrowLeft, BookOpen, Cloud, Download, FolderGit2, FolderOpen, HardDrive, ShieldCheck } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export interface AboutGuidePageProps {
	year: number;
	focusGuide?: boolean;
	onOpenStorageHub?: () => void;
	onBackToRoster?: () => void;
}

const FOCUS_RING = 'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none';

export function AboutGuidePage({ year, focusGuide = false, onOpenStorageHub, onBackToRoster }: AboutGuidePageProps) {
	const guideRef = useRef<HTMLElement | null>(null);

	useEffect(() => {
		if (!focusGuide || !guideRef.current) return;
		guideRef.current.scrollIntoView({ behavior: 'auto', block: 'start' });
	}, [focusGuide]);

	return (
		<article className="about about-guide font-ui">
			<section id="sync-guide" ref={guideRef} className="about-guide-section" aria-labelledby="sync-guide-heading">
				<header className="about-guide-hero">
					<div className="about-guide-kicker">
						<BookOpen className="size-4" aria-hidden="true" />
						<span>Storage &amp; Migration Guide</span>
					</div>
					<h1 id="sync-guide-heading">Sync, Backup &amp; Moving Devices</h1>
					<p className="about-guide-lead">
						Character Curio saves your sheets privately in this browser with no account required. To move between a
						computer, phone, or tablet—or protect against clearing browser data—use either a one-time backup file or a
						personal Sync Vault.
					</p>
					<div className="about-guide-actions">
						{onOpenStorageHub && (
							<Button type="button" size="sm" className={cn('about-guide-btn', FOCUS_RING)} onClick={onOpenStorageHub}>
								<HardDrive className="size-4" aria-hidden="true" />
								<span>Open Data &amp; Storage</span>
							</Button>
						)}
						{onBackToRoster && (
							<Button
								type="button"
								variant="outline"
								size="sm"
								className={cn('about-guide-btn', FOCUS_RING)}
								onClick={onBackToRoster}
							>
								<ArrowLeft className="size-4" aria-hidden="true" />
								<span>Back to Roster</span>
							</Button>
						)}
					</div>
				</header>

				<div className="about-guide-grid">
					<section className="about-guide-card" aria-labelledby="guide-one-time">
						<h2 id="guide-one-time">
							<Download className="size-4 text-primary" aria-hidden="true" />
							<span>Option 1: One-Time Backup File</span>
						</h2>
						<ol className="about-guide-steps">
							<li>
								Open <strong>Data &amp; Storage</strong> from the Roster bar or the bottom footer.
							</li>
							<li>
								Switch to <strong>Backup &amp; Files</strong> and choose <strong>Export All</strong>.
							</li>
							<li>
								Open the saved <code>.bundle.curio.json</code> file on your next device using <strong>Import</strong> or
								drag-and-drop.
							</li>
						</ol>
					</section>

					<section className="about-guide-card" aria-labelledby="guide-vault-options">
						<h2 id="guide-vault-options">
							<Cloud className="size-4 text-primary" aria-hidden="true" />
							<span>Option 2: Ongoing Sync Vault</span>
						</h2>
						<ul className="about-guide-list">
							<li>
								<strong>Google Drive</strong>: Signs in with Google and keeps sheets inside a private{' '}
								<code>Character Curio</code> folder created by this app.
							</li>
							<li>
								<strong>Local Folder</strong>: Writes plain files to any folder on your computer—including Dropbox,
								OneDrive, iCloud, or Google Drive desktop folders.
							</li>
							<li>
								<strong>Personal GitHub Repo</strong>: Stores versioned sheet files directly inside a private or public
								repository you control.
							</li>
						</ul>
					</section>
				</div>

				<section className="about-guide-card about-guide-wide" aria-labelledby="guide-github-setup">
					<h2 id="guide-github-setup">
						<FolderGit2 className="size-4 text-primary" aria-hidden="true" />
						<span>Step-by-Step: Personal GitHub Repo</span>
					</h2>
					<ol className="about-guide-steps">
						<li>Create an empty GitHub repository, private or public.</li>
						<li>
							Open GitHub{' '}
							<strong>
								Settings &rarr; Developer settings &rarr; Personal access tokens &rarr; Fine-grained tokens
							</strong>{' '}
							and generate a token scoped only to that repository with{' '}
							<strong>Repository permissions &rarr; Contents: Read and write</strong>.
						</li>
						<li>
							In Character Curio, open <strong>Data &amp; Storage &rarr; Sync Vault</strong> and fill in Owner, Repo,
							Branch, Folder, and your token.
						</li>
						<li>
							Select <strong>Connect &amp; Sync</strong>. Character Curio writes clean files into your repo:
							<code>characters/</code>, <code>templates/</code>, <code>presets.curio.json</code>, and{' '}
							<code>settings.curio.json</code>.
						</li>
						<li>
							To connect a second device, enter the same repo details and token there and click{' '}
							<strong>Connect &amp; Sync</strong> to pull your sheets and settings down automatically.
						</li>
					</ol>
				</section>

				<div className="about-guide-grid">
					<section className="about-guide-card" aria-labelledby="guide-travels">
						<h2 id="guide-travels">
							<FolderOpen className="size-4 text-primary" aria-hidden="true" />
							<span>What Migrates With You</span>
						</h2>
						<ul className="about-guide-list">
							<li>All characters, GMCs, vehicles, locations, and sheet templates.</li>
							<li>Saved custom trait set presets.</li>
							<li>Subscribed community catalog feeds.</li>
							<li>Roster grouping, Play pillars toggle, and roller Keep Separate mode.</li>
						</ul>
					</section>

					<section className="about-guide-card" aria-labelledby="guide-local-only">
						<h2 id="guide-local-only">
							<ShieldCheck className="size-4 text-primary" aria-hidden="true" />
							<span>What Stays on This Device</span>
						</h2>
						<ul className="about-guide-list">
							<li>Your GitHub token, Google session token, and custom OAuth Client ID.</li>
							<li>Desktop folder permissions and per-device sync history.</li>
							<li>Light or dark display theme preference.</li>
						</ul>
					</section>
				</div>

				<section className="about-guide-card about-guide-wide" aria-labelledby="guide-conflicts">
					<h2 id="guide-conflicts">Handling Offline Conflicts</h2>
					<p>
						If you edit the same sheet offline on two devices before syncing, Character Curio never overwrites your
						work.
						<strong>Sync Vault</strong> pauses that sheet and lets you choose <strong>Keep Local</strong>,{' '}
						<strong>Keep Remote</strong>, or <strong>Keep Both</strong>.
					</p>
				</section>
			</section>

			<section className="about-license-section" aria-labelledby="about-curio-heading">
				<h2 id="about-curio-heading">About Character Curio</h2>

				<p>
					Cortex Prime is the award-winning world-building tabletop RPG system for forging unique, compelling game
					experiences from a set of modular rules mechanics available at{' '}
					<a href="https://www.cortexrpg.com" target="_blank" rel="noopener noreferrer">
						CortexRPG.com
					</a>
					.
				</p>

				<p>
					Cortex is &copy; {year} Dire Wolf Digital, LLC. Cortex, Cortex Prime, associated logos and trade dress are the
					trademarks of Dire Wolf Digital, LLC. Iconography used with permission.
				</p>

				<p>
					If you wish to publish or sell what you make using this tool, it is your responsibility to ensure you have the
					proper license or right for any resources used. No rights are granted through the use of this tool.
				</p>

				<p>
					<a href="https://github.com/lynn0702/cortex-toolkit" target="_blank" rel="noopener noreferrer">
						<i className="fab fa-github" aria-hidden="true" /> Source on GitHub
					</a>
				</p>
			</section>
		</article>
	);
}

export default AboutGuidePage;
