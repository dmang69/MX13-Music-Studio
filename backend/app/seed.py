"""Idempotent first-boot seeder for MX13 Music Studios & Distribution (strictly music production)."""

from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy.orm import Session

from app.config import DEFAULT_PRICING_CONFIG
from app.models import (
    Artist,
    ArtworkAsset,
    Collaboration,
    CreationRecord,
    EpkPage,
    LabelApproval,
    MarketingCampaign,
    MarketplaceItem,
    PricingConfig,
    Project,
    Release,
    RightsRecord,
    RoyaltyLedger,
    RoyaltySplit,
    SmartLink,
    SoundEffect,
    Tenant,
    Track,
    TrackVersion,
    User,
    VideoProject,
    VoiceProfile,
)
from app.providers.audio_engine import synthesize_sfx_wav, synthesize_track_wav
from app.security import hash_password

DEMO_DISCLOSURE = (
    "Generated locally via MX13 Procedural Synth Preview Engine (DEMO_SYNTH_PREVIEW). "
    "Connect a licensed music/video API provider in AI Model Manager for studio-grade AI generation."
)


def seed_database(db: Session) -> None:
    """Idempotently populate the MX13 Music Studios workspace on first boot."""
    if db.get(PricingConfig, "default") is None:
        db.add(PricingConfig(id="default", config_json=DEFAULT_PRICING_CONFIG))
        db.flush()

    existing_user = db.query(User).filter(User.email == "dan@mx13studios.com").first()
    if existing_user is not None:
        return

    tenant = Tenant(
        name="MX13 Music Studios",
        slug="mx13-music-studios",
        plan="studio",
        processing_mode="hybrid",
    )
    db.add(tenant)
    db.flush()

    admin_user = User(
        tenant_id=tenant.id,
        email="dan@mx13studios.com",
        display_name="Dan Owings",
        password_hash=hash_password("MX13Studio!2026"),
        role="admin",
        workspace_mode="studio",
        plan="studio",
        credits_balance=1240,
        mfa_enabled=False,
    )
    db.add(admin_user)
    db.flush()

    # Original Music Artists & Studio Roster
    artist_specs = [
        {
            "key": "mean_streets",
            "name": "Mean Streets of 13th Street",
            "persona_title": "Outlaw Country & Alt-Rock Band",
            "genre": "Alternative Rock",
            "subgenre": "Outlaw Country Rock",
            "bio": "Gritty guitars, analog basslines, and candid storytelling recorded between late-night studio sessions and live room takes.",
            "visual_identity": "Warm tungsten studio glass, brushed gold hardware, dark vinyl minimalism.",
            "vocal_profile_summary": "Raspy mid-baritone lead with layered live-room backing harmonies.",
            "avatar_url": "/assets/album-rabbit-holes.png",
            "banner_url": "/assets/album-rabbit-holes.png",
            "brand_colors": ["#D9B66C", "#090B10", "#06D6F0"],
            "tags": ["Outlaw Rock", "Alt-Rock", "Live Band"],
        },
        {
            "key": "kaelen_vance",
            "name": "Kaelen Vance",
            "persona_title": "Electronic Producer & Vocalist",
            "genre": "Electronic",
            "subgenre": "Analog Synthwave",
            "bio": "Hardware modular synthesis, crisp sidechained percussion, and wide cinematic hooks tailored for headphones and festival stages.",
            "visual_identity": "Obsidian console surfaces, electric cyan frequency rings, studio oscilloscope minimalism.",
            "vocal_profile_summary": "Smooth modern tenor with subtle stereo vocal doubling.",
            "avatar_url": "/assets/album-midnight-frequency.png",
            "banner_url": "/assets/album-midnight-frequency.png",
            "brand_colors": ["#06D6F0", "#090B10", "#98A2B3"],
            "tags": ["Synthwave", "Electronic", "Producer"],
        },
        {
            "key": "nora_sterling",
            "name": "Nora Sterling",
            "persona_title": "Indie Soul Singer-Songwriter",
            "genre": "Indie Soul",
            "subgenre": "Acoustic Folk & R&B",
            "bio": "Intimate ribbon-mic vocals paired with acoustic cedar guitar, Rhodes electric piano, and restrained upright bass arrangements.",
            "visual_identity": "Editorial monochrome portraiture, champagne gold accents, acoustic wood grain.",
            "vocal_profile_summary": "Warm expressive mezzo-soprano with natural room ambience.",
            "avatar_url": "/assets/album-glass-cedar.png",
            "banner_url": "/assets/album-glass-cedar.png",
            "brand_colors": ["#E5C17D", "#141210", "#F2F5FA"],
            "tags": ["Indie Soul", "Acoustic", "Songwriter"],
        },
        {
            "key": "vespera",
            "name": "Vespera",
            "persona_title": "Hip-Hop & Beat Collective",
            "genre": "Hip-Hop",
            "subgenre": "Dark Atmospheric Rap",
            "bio": "Precision cadence over deep 808 sub-bass, sparse acoustic piano loops, and tight studio drum programming.",
            "visual_identity": "Deep graphite minimalism, restrained violet frequency bars, studio vinyl typography.",
            "vocal_profile_summary": "Crisp baritone rap cadence with stacked hook ad-libs.",
            "avatar_url": "/assets/album-sub-bass-meridian.png",
            "banner_url": "/assets/album-sub-bass-meridian.png",
            "brand_colors": ["#8B6CF6", "#090B10", "#D9B66C"],
            "tags": ["Hip-Hop", "Beats", "Producer Collective"],
        },
        {
            "key": "elena_cruz",
            "name": "Elena Cruz",
            "persona_title": "Composer & Sound Designer",
            "genre": "Ambient",
            "subgenre": "Modern Score & Instrumental",
            "bio": "Layered string ensembles, felt piano, and tape-saturated modular pads crafted for albums and visual media sync.",
            "visual_identity": "Studio acoustic paneling, clean cyan waveforms, quiet editorial typography.",
            "vocal_profile_summary": "Airy wordless vocal textures and choral pads.",
            "avatar_url": "/assets/studio-console.png",
            "banner_url": "/assets/studio-console.png",
            "brand_colors": ["#06D6F0", "#11141C", "#8B6CF6"],
            "tags": ["Ambient", "Score", "Instrumental"],
        },
        {
            "key": "mx13_collective",
            "name": "MX13 Session Collective",
            "persona_title": "In-House Studio Musicians",
            "genre": "Pop / Rock",
            "subgenre": "Session Instrumentation",
            "bio": "Versatile multi-instrumentalists providing drums, bass, brass, and vocal harmony stems across independent releases.",
            "visual_identity": "Champagne gold studio insignia on matte obsidian sleeves.",
            "vocal_profile_summary": "Balanced ensemble choir and backing vocals.",
            "avatar_url": "/assets/artist-studio-collective.png",
            "banner_url": "/assets/artist-studio-collective.png",
            "brand_colors": ["#D9B66C", "#11141C", "#F2F5FA"],
            "tags": ["Session Players", "Stems", "Anthology"],
        },
    ]

    artists_by_key: dict[str, Artist] = {}
    for spec in artist_specs:
        a = Artist(
            tenant_id=tenant.id,
            name=spec["name"],
            persona_title=spec["persona_title"],
            genre=spec["genre"],
            subgenre=spec["subgenre"],
            bio=spec["bio"],
            visual_identity=spec["visual_identity"],
            vocal_profile_summary=spec["vocal_profile_summary"],
            avatar_url=spec["avatar_url"],
            banner_url=spec["banner_url"],
            brand_colors=spec["brand_colors"],
            tags=spec["tags"],
            social_links={"instagram": f"https://instagram.com/mx13_{spec['key']}", "youtube": "https://youtube.com/@mx13musicstudios"},
        )
        db.add(a)
        db.flush()
        artists_by_key[spec["key"]] = a

    # Original Music Projects & Tracks
    track_specs = [
        {
            "key": "rabbit_holes",
            "artist_key": "mean_streets",
            "title": "Rabbit Holes",
            "genre": "Alternative Rock",
            "subgenre": "Outlaw Country Rock",
            "bpm": 122,
            "musical_key": "D minor",
            "mood": "Gritty Honest Drive",
            "energy": 84,
            "duration_sec": 8,
            "isrc": "CA-MX1-26-00001",
            "prompt": "Outlaw country rock anthem with punchy analog bass, overdrive guitars, tight live snare at 122 BPM.",
            "lyrics": "[Verse 1]\nLate-night gravel down on Thirteenth Street\nHeadlights cutting through the summer heat\n[Chorus]\nFalling down the rabbit holes we dig ourselves\nDusting off the truth we left upon the shelf",
            "cover": "/assets/album-rabbit-holes.png",
        },
        {
            "key": "midnight_frequency",
            "artist_key": "kaelen_vance",
            "title": "Midnight Frequency",
            "genre": "Electronic",
            "subgenre": "Analog Synthwave",
            "bpm": 118,
            "musical_key": "A minor",
            "mood": "Nocturnal Focus",
            "energy": 82,
            "duration_sec": 8,
            "isrc": "CA-MX1-26-00002",
            "prompt": "Warm analog synthwave groove with shimmering arpeggios, punchy kick, wide stereo pad at 118 BPM.",
            "lyrics": "[Verse 1]\nTuned into the quiet static after two\nEvery fader glowing soft electric blue\n[Chorus]\nHold the midnight frequency until the dawn\nEvery signal carries on and on",
            "cover": "/assets/album-midnight-frequency.png",
        },
        {
            "key": "glass_and_cedar",
            "artist_key": "nora_sterling",
            "title": "Glass & Cedar",
            "genre": "Indie Soul",
            "subgenre": "Acoustic R&B",
            "bpm": 92,
            "musical_key": "G major",
            "mood": "Warm Intimate",
            "energy": 58,
            "duration_sec": 8,
            "isrc": "CA-MX1-26-00003",
            "prompt": "Warm acoustic guitar and Rhodes electric piano ballad with brushed snare and soulful vocal lead at 92 BPM.",
            "lyrics": "[Verse 1]\nMorning light across the cedar grain\nCoffee cooling by the windowpane\n[Chorus]\nBuilt of glass and cedar, steady in the wind\nEvery quiet ending is where we begin",
            "cover": "/assets/album-glass-cedar.png",
        },
        {
            "key": "sub_bass_meridian",
            "artist_key": "vespera",
            "title": "Sub-Bass Meridian",
            "genre": "Hip-Hop",
            "subgenre": "Dark Atmospheric Rap",
            "bpm": 134,
            "musical_key": "F# minor",
            "mood": "Focused Confident",
            "energy": 88,
            "duration_sec": 8,
            "isrc": "CA-MX1-26-00004",
            "prompt": "Deep 808 sub-bass, sparse minor piano chords, crisp hi-hat rolls and punchy snare at 134 BPM.",
            "lyrics": "[Verse 1]\nMeters climbing in the booth at 3 AM\nWriting every bar without a middleman\n[Chorus]\nCrossing every line on the sub-bass meridian\nOwn the master tape from the very beginning",
            "cover": "/assets/album-sub-bass-meridian.png",
        },
    ]

    seeded_tracks: dict[str, Track] = {}
    seeded_projects: dict[str, Project] = {}

    for spec in track_specs:
        artist = artists_by_key[spec["artist_key"]]
        project = Project(
            tenant_id=tenant.id,
            artist_id=artist.id,
            title=spec["title"],
            description=spec["prompt"],
            genre=spec["genre"],
            bpm=spec["bpm"],
            musical_key=spec["musical_key"],
            status="mastered",
            daw_state={
                "bpm": spec["bpm"],
                "time_signature": "4/4",
                "master_volume": 0.88,
                "channels": [
                    {"id": "ch_drums", "name": "Drums & Kick", "volume": 0.85, "pan": 0.0, "mute": False, "solo": False},
                    {"id": "ch_bass", "name": "Sub & Bass", "volume": 0.82, "pan": 0.0, "mute": False, "solo": False},
                    {"id": "ch_synths", "name": "Keys & Guitars", "volume": 0.78, "pan": -0.1, "mute": False, "solo": False},
                    {"id": "ch_vox", "name": "Lead Vocals", "volume": 0.9, "pan": 0.0, "mute": False, "solo": False},
                ],
                "markers": [
                    {"time_sec": 0, "label": "Intro"},
                    {"time_sec": 2, "label": "Verse 1"},
                    {"time_sec": 4, "label": "Chorus"},
                    {"time_sec": 7, "label": "Outro"},
                ],
            },
        )
        db.add(project)
        db.flush()
        seeded_projects[spec["key"]] = project

        wav_path, sha256 = synthesize_track_wav(
            f"seed_{spec['key']}",
            bpm=spec["bpm"],
            musical_key=spec["musical_key"],
            genre=spec["genre"],
            duration_sec=spec["duration_sec"],
            energy=spec["energy"],
        )

        track = Track(
            tenant_id=tenant.id,
            project_id=project.id,
            artist_id=artist.id,
            title=spec["title"],
            prompt=spec["prompt"],
            lyrics=spec["lyrics"],
            genre=spec["genre"],
            subgenre=spec["subgenre"],
            bpm=spec["bpm"],
            musical_key=spec["musical_key"],
            mood=spec["mood"],
            energy=spec["energy"],
            duration_sec=spec["duration_sec"],
            instruments=["Analog Bass", "Electric Guitar", "Studio Drums", "Warm Pad"],
            vocal_style=artist.vocal_profile_summary,
            duet_mode=False,
            language="en",
            structure=["Intro", "Verse 1", "Chorus", "Outro"],
            isrc=spec["isrc"],
            explicit=False,
            audio_file_path=str(wav_path),
            audio_sha256=sha256,
            cover_art_url=spec["cover"],
            generation_source="DEMO_SYNTH_PREVIEW",
            provider_id="local_synth",
            disclosure=DEMO_DISCLOSURE,
            mix_settings={"eq_low_db": 1.5, "eq_mid_db": 0.0, "eq_high_db": 2.0, "lufs_target": -14.0},
            version_number=1,
            status="ready",
        )
        db.add(track)
        db.flush()
        seeded_tracks[spec["key"]] = track

        db.add(
            TrackVersion(
                tenant_id=tenant.id,
                track_id=track.id,
                version_number=1,
                label="Initial Studio Preview Master",
                notes="Seeded MX13 studio preview synthesized locally at 44.1kHz stereo.",
                audio_file_path=str(wav_path),
                audio_sha256=sha256,
                generation_source="DEMO_SYNTH_PREVIEW",
                parameters={"bpm": spec["bpm"], "musical_key": spec["musical_key"], "genre": spec["genre"]},
            )
        )

        db.add(
            CreationRecord(
                tenant_id=tenant.id,
                track_id=track.id,
                creator_name="Dan Owings",
                generation_source="DEMO_SYNTH_PREVIEW",
                provider_id="local_synth",
                prompt_snapshot=spec["prompt"],
                lyrics_snapshot=spec["lyrics"],
                parameters={"bpm": spec["bpm"], "musical_key": spec["musical_key"], "genre": spec["genre"], "isrc": spec["isrc"]},
                audio_sha256=sha256,
                human_authorship_notes="Original concept, lyrics, and arrangement authored in MX13 Music Studios.",
            )
        )

        db.add(
            VideoProject(
                tenant_id=tenant.id,
                project_id=project.id,
                track_id=track.id,
                artist_id=artist.id,
                title=f"{spec['title']} — Official Music Video Storyboard",
                concept=f"Studio performance & visual treatment for {artist.name}: {artist.visual_identity}",
                aspect_ratio="16:9",
                style=artist.visual_identity,
                scenes=[
                    {"index": 0, "section": "Intro", "duration_sec": 12, "camera": "Slow dolly push-in", "prompt": f"Dimly lit recording studio introducing {artist.name}", "lyric_cue": "Instrumental opening"},
                    {"index": 1, "section": "Verse 1", "duration_sec": 28, "camera": "Handheld close performance shot", "prompt": f"Warm tungsten lighting matching {artist.brand_colors[0]} palette", "lyric_cue": spec["lyrics"].splitlines()[1] if len(spec["lyrics"].splitlines()) > 1 else ""},
                    {"index": 2, "section": "Chorus", "duration_sec": 32, "camera": "Dynamic rhythm cut on snare hits", "prompt": f"Live stage lighting performance for '{spec['title']}'", "lyric_cue": spec["title"]},
                    {"index": 3, "section": "Outro", "duration_sec": 16, "camera": "Slow pull-back to silhouette", "prompt": "Acoustic stage lights fade to black", "lyric_cue": "Final sustain"},
                ],
                generation_source="DEMO_SYNTH_PREVIEW",
                provider_id="local_storyboard",
                disclosure=DEMO_DISCLOSURE,
                status="storyboard_ready",
            )
        )

        db.add(
            ArtworkAsset(
                tenant_id=tenant.id,
                project_id=project.id,
                artist_id=artist.id,
                title=f"{spec['title']} — Cover Master",
                prompt=f"3000x3000 album cover for {artist.name} — {spec['title']}",
                width=3000,
                height=3000,
                color_space="RGB",
                file_format="PNG",
                image_url=spec["cover"],
                distributor_valid=True,
                validation_report={"valid": True, "errors": [], "warnings": []},
                generation_source="DEMO_SYNTH_PREVIEW",
            )
        )

    # Sound effects
    sfx_path = synthesize_sfx_wav("seed_sub_impact", category="Studio Transition", duration_sec=2.0)
    db.add(
        SoundEffect(
            tenant_id=tenant.id,
            title="Analog Sub-Drop Transition",
            category="Studio Transition",
            prompt="Deep warm analog sub-bass transition with gentle room tail",
            duration_sec=2.0,
            audio_file_path=str(sfx_path),
            generation_source="DEMO_SYNTH_PREVIEW",
        )
    )

    # Voice profiles (synthetic preset + verified-consent artist voice)
    db.add_all(
        [
            VoiceProfile(
                tenant_id=tenant.id,
                artist_id=artists_by_key["kaelen_vance"].id,
                name="Kaelen Studio Tenor (Synthetic Preset)",
                voice_type="synthetic",
                timbre="Warm Electronic Tenor",
                language="en",
                provider_id="local_models",
                is_cloned=False,
                consent_verified=True,
                consent_holder_name="MX13 Music Studios (Synthetic)",
                consent_document_ref="SYNTH-PRESET-001",
                consent_recorded_at=datetime.now(timezone.utc),
            ),
            VoiceProfile(
                tenant_id=tenant.id,
                artist_id=artists_by_key["nora_sterling"].id,
                name="Nora Warm Mezzo (Licensed Preset)",
                voice_type="licensed_preset",
                timbre="Expressive Indie Soul Mezzo",
                language="en",
                provider_id="elevenlabs",
                is_cloned=False,
                consent_verified=True,
                consent_holder_name="MX13 Music Studios (Licensed)",
                consent_document_ref="LIC-VOICE-002",
                consent_recorded_at=datetime.now(timezone.utc),
            ),
        ]
    )

    # Seeded Distribution Draft Release
    rabbit_track = seeded_tracks["rabbit_holes"]
    freq_track = seeded_tracks["midnight_frequency"]
    draft_release = Release(
        tenant_id=tenant.id,
        artist_id=artists_by_key["mean_streets"].id,
        title="Rabbit Holes (Single)",
        release_type="single",
        upc="198013000101",
        label_name="MX13 Records",
        genre="Alternative Rock",
        language="en",
        release_date="2026-06-13",
        explicit=False,
        copyright_c="© 2026 MX13 Records",
        copyright_p="℗ 2026 MX13 Records",
        cover_art_url="/assets/album-rabbit-holes.png",
        track_ids=[rabbit_track.id],
        target_dsps=["Spotify", "Apple Music", "YouTube Music", "Amazon Music", "Tidal"],
        territories=["Worldwide"],
        distribution_mode="sandbox",
        status="draft",
        user_approved=False,
    )
    db.add(draft_release)
    db.flush()

    # Royalty splits totaling 100%
    db.add_all(
        [
            RoyaltySplit(
                tenant_id=tenant.id,
                release_id=draft_release.id,
                collaborator_name="Dan Owings",
                collaborator_email="dan@mx13studios.com",
                role="Producer / Songwriter",
                percentage=70.0,
                accepted=True,
            ),
            RoyaltySplit(
                tenant_id=tenant.id,
                release_id=draft_release.id,
                collaborator_name="MX13 Publishing",
                collaborator_email="publishing@mx13studios.com",
                role="Label & Administration",
                percentage=30.0,
                accepted=True,
            ),
        ]
    )

    # Seeded Royalty Ledger entries — explicitly tagged SANDBOX_DEMO
    db.add_all(
        [
            RoyaltyLedger(
                tenant_id=tenant.id,
                idempotency_key="seed-demo-royalty-001",
                release_id=draft_release.id,
                track_id=rabbit_track.id,
                entry_type="streaming_royalty",
                source_dsp="Spotify (Sandbox Sample)",
                territory="CA",
                amount_cad=142.85,
                streams_count=31400,
                description="Sample sandbox royalty statement for UI preview (NOT live DSP earnings).",
                data_origin="SANDBOX_DEMO",
            ),
            RoyaltyLedger(
                tenant_id=tenant.id,
                idempotency_key="seed-demo-royalty-002",
                release_id=draft_release.id,
                track_id=freq_track.id,
                entry_type="streaming_royalty",
                source_dsp="Apple Music (Sandbox Sample)",
                territory="US",
                amount_cad=98.40,
                streams_count=14200,
                description="Sample sandbox royalty statement for UI preview (NOT live DSP earnings).",
                data_origin="SANDBOX_DEMO",
            ),
        ]
    )

    # Rights records
    db.add_all(
        [
            RightsRecord(
                tenant_id=tenant.id,
                track_id=rabbit_track.id,
                release_id=draft_release.id,
                title="Rabbit Holes",
                rights_holder="MX13 Records",
                pro_affiliation="SOCAN",
                isrc=rabbit_track.isrc,
                iswc="T-313.000.001-3",
                ai_disclosure="Human-Directed AI Assisted (Local Preview)",
                license_type="All Rights Reserved",
                sync_cleared=True,
                notes="100% one-stop master and publishing clearance administered by MX13 Records.",
            ),
            RightsRecord(
                tenant_id=tenant.id,
                track_id=freq_track.id,
                title="Midnight Frequency",
                rights_holder="MX13 Records",
                pro_affiliation="SOCAN",
                isrc=freq_track.isrc,
                iswc="T-313.000.002-4",
                ai_disclosure="Human-Directed AI Assisted (Local Preview)",
                license_type="All Rights Reserved",
                sync_cleared=True,
                notes="Cleared for film, broadcast, and commercial sync licensing.",
            ),
        ]
    )

    # Label Approvals
    db.add(
        LabelApproval(
            tenant_id=tenant.id,
            release_id=draft_release.id,
            artist_id=artists_by_key["mean_streets"].id,
            title="Rabbit Holes — Final Master & Artwork Sign-Off",
            stage="A&R Master Sign-Off",
            status="pending",
            reviewer_notes="Verify -14 LUFS loudness target and 3000x3000 cover spec before distribution package export.",
            requested_by="Dan Owings",
        )
    )

    # Marketing Campaign
    db.add(
        MarketingCampaign(
            tenant_id=tenant.id,
            release_id=draft_release.id,
            artist_id=artists_by_key["mean_streets"].id,
            name="Rabbit Holes — Single Release Rollout",
            channels=["YouTube Shorts", "Instagram Reels", "TikTok", "Press EPK"],
            budget_cad=250.0,
            copy_assets={
                "headline": "'Rabbit Holes' — the new single from Mean Streets of 13th Street.",
                "social_hook": "Live guitars, honest songwriting, mastered at -14 LUFS. Pre-save now.",
                "press_angle": "Independent outlaw rock release written, produced, and packaged in MX13 Music Studios.",
            },
            status="draft",
            user_approved=False,
        )
    )

    # Smart Links
    db.add(
        SmartLink(
            tenant_id=tenant.id,
            release_id=draft_release.id,
            slug="rabbit-holes",
            title="Mean Streets of 13th Street — Rabbit Holes",
            destinations={
                "spotify": "https://open.spotify.com/search/Rabbit%20Holes%20Mean%20Streets",
                "apple_music": "https://music.apple.com/search?term=Rabbit%20Holes%20Mean%20Streets",
                "youtube": "https://youtube.com/@mx13musicstudios",
            },
            clicks_demo=418,
            data_origin="SANDBOX_DEMO",
        )
    )

    # EPK Page
    db.add(
        EpkPage(
            tenant_id=tenant.id,
            artist_id=artists_by_key["mean_streets"].id,
            title="Mean Streets of 13th Street — Official Press Kit",
            headline="Outlaw Country Rock & Alt-Rock from MX13 Records",
            bio="Mean Streets of 13th Street pairs gritty live-room guitars, warm analog bass, and direct lyricism into modern rock records built for road trips and late nights.",
            press_quotes=[
                "\"Raw guitar tone with crisp modern mastering and a chorus built for live crowds.\" — Independent Music Review (Sample)",
                "\"Unfiltered storytelling backed by disciplined studio production.\" — Northern Sound Press (Sample)",
            ],
            highlights=[
                "Lead Single: 'Rabbit Holes' (ISRC CA-MX1-26-00001)",
                "One-Stop Master & Publishing Cleared via MX13 Records",
                "Full 16:9 / 9:16 Music Video Storyboard & 6-Stem Pack Ready",
            ],
            contact_email="press@mx13studios.com",
            hero_image_url="/assets/album-rabbit-holes.png",
        )
    )

    # Collaboration
    db.add(
        Collaboration(
            tenant_id=tenant.id,
            project_id=seeded_projects["rabbit_holes"].id,
            collaborator_name="Elena Cruz (Mastering)",
            collaborator_email="elena@mx13studios.com",
            role="Mastering Engineer",
            permission="edit",
            status="active",
            notes="Final stereo width check and -14 LUFS streaming normalization.",
        )
    )

    # Marketplace Items
    db.add_all(
        [
            MarketplaceItem(
                tenant_id=tenant.id,
                title="Studio Live-Room Drum & Bass Loop Pack",
                category="Beat Pack",
                seller_name="MX13 Sound Lab",
                description="48 punchy studio drum breaks, warm room snares, and analog bass loops (24-bit WAV).",
                price_credits=40,
                price_cad=14.0,
                license_terms="Royalty-Free Commercial",
                preview_url=f"/api/v1/studio/tracks/{rabbit_track.id}/audio.wav",
                sales_count=18,
            ),
            MarketplaceItem(
                tenant_id=tenant.id,
                title="Analog Synthwave & Arpeggio Stems Vol. 1",
                category="Stems",
                seller_name="Kaelen Vance Studio",
                description="Multi-track stems at 118 BPM in A minor, ready for DAW remixing and sync licensing.",
                price_credits=60,
                price_cad=22.0,
                license_terms="Royalty-Free Commercial + Sync",
                preview_url=f"/api/v1/studio/tracks/{freq_track.id}/audio.wav",
                sales_count=12,
            ),
            MarketplaceItem(
                tenant_id=tenant.id,
                title="Studio Performance LUT & Lyric Video Template Kit",
                category="Video LUT",
                seller_name="MX13 Visual Studio",
                description="Warm tungsten and obsidian-cyan color LUTs plus 16:9 / 9:16 music video templates.",
                price_credits=30,
                price_cad=12.0,
                license_terms="Unlimited Commercial Projects",
                preview_url="/assets/studio-console.png",
                sales_count=9,
            ),
        ]
    )

    db.commit()
