import { VideoPrivacy } from '@peertube/peertube-models'
import { CONFIG } from '@server/initializers/config.js'
import { isStreamingPlaylist, MStreamingPlaylistVideo, MVideo } from '@server/types/models/index.js'
import express from 'express'

// Fork: a video is published when it was first published. For a video first published elsewhere (a mirror),
// that is its original publication date; otherwise the date it was published on this instance.
// Keep in sync with the publishedAt sort and date filters of VideosIdListQueryBuilder.
export function getVideoPublicationDate (video: Pick<MVideo, 'publishedAt' | 'originallyPublishedAt'>) {
  return video.originallyPublishedAt ?? video.publishedAt
}

export function getVideoThumbnailFile (files: express.UploadFiles): Express.Multer.File {
  const file = files?.['previewfile'] || files?.['thumbnailfile']
  if (!file) return undefined

  return file[0]
}

export function getVideoWithAttributes (res: express.Response) {
  return res.locals.videoAPI ||
    res.locals.videoAP ||
    res.locals.videoFull ||
    res.locals.videoWithBlacklist ||
    res.locals.videoWithRights
}

export function extractVideo (videoOrPlaylist: MVideo | MStreamingPlaylistVideo) {
  return isStreamingPlaylist(videoOrPlaylist)
    ? videoOrPlaylist.Video
    : videoOrPlaylist
}

export function getPrivaciesForFederation () {
  return (CONFIG.FEDERATION.VIDEOS.FEDERATE_UNLISTED === true)
    ? [ { privacy: VideoPrivacy.PUBLIC }, { privacy: VideoPrivacy.UNLISTED } ]
    : [ { privacy: VideoPrivacy.PUBLIC } ]
}

export function getExtFromMimetype (mimeTypes: { [id: string]: string | string[] }, mimeType: string) {
  const value = mimeTypes[mimeType]

  if (Array.isArray(value)) return value[0]

  return value
}

export function peertubeLicenceToSPDX (licence: number) {
  return {
    1: 'CC-BY-4.0',
    2: 'CC-BY-SA-4.0',
    3: 'CC-BY-ND-4.0',
    4: 'CC-BY-NC-4.0',
    5: 'CC-BY-NC-SA-4.0',
    6: 'CC-BY-NC-ND-4.0',
    7: 'CC0'
  }[licence]
}

export function spdxToPeertubeLicence (licence: string) {
  return {
    'CC-BY-4.0': 1,
    'CC-BY-SA-4.0': 2,
    'CC-BY-ND-4.0': 3,
    'CC-BY-NC-4.0': 4,
    'CC-BY-NC-SA-4.0': 5,
    'CC-BY-NC-ND-4.0': 6,
    'CC0': 7
  }[licence]
}
