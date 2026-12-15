# Voice and Audio

## Required features
Speech-to-text, text-to-speech, real-time voice conversation, audio transcription and summarization, English and Spanish. User can switch between text and voice; interface may suggest the most suitable mode.

## Owner voice cloning
Only the owner's own voice may be cloned initially. Obtain explicit confirmation that the sample is the owner's and is authorized for this purpose. Do not clone other people. Store source sample and derived voice assets in a dedicated private owner-only bucket. Treat samples and transcripts as sensitive. Before sending a sample to an external voice provider, show provider, purpose, retention/training settings and obtain explicit approval. Provide deletion of sample and derived assets. Do not use cloned audio for deception, impersonation or bypassing identity checks.

## Audio pipeline
Validate upload/stream -> classify -> transcribe/process via approved provider -> apply privacy gateway to transcript/context -> summarize/respond -> allow user review. Show recording indicator, stop/mute, live transcript and text fallback. External speech providers are processors; review costs, retention, region and terms.
