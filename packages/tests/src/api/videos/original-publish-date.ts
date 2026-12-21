/* oxlint-disable @typescript-eslint/no-unused-expressions,@typescript-eslint/require-await */

import { wait } from '@peertube/peertube-core-utils'
import { HttpStatusCode } from '@peertube/peertube-models'
import {
  cleanupTests,
  createSingleServer,
  makeGetRequest,
  PeerTubeServer,
  setAccessTokensToServers,
  setDefaultVideoChannel,
  waitJobs
} from '@peertube/peertube-server-commands'
import { expect } from 'chai'

// Fork behaviour: a video's publication date is its original publication date when it has one
// (a mirror of a video first published elsewhere), and the date it was published here otherwise.
// The API's publishedAt, every list sorted by publishedAt, the publication date filters of the search,
// the order of equally relevant search results and the sitemap all use that date.
describe('Test the original publication date as the publication date', function () {
  let server: PeerTubeServer

  const name = 'quetzal heliotrope'
  const original = '2001-02-03T04:05:06.000Z'

  let beforeUploads: string
  let uuidA: string // no original date, uploaded first
  let uuidB: string // original date in 2001, uploaded second
  let uuidC: string // no original date, uploaded last

  before(async function () {
    this.timeout(120000)

    server = await createSingleServer(1)
    await setAccessTokensToServers([ server ])
    await setDefaultVideoChannel([ server ])

    beforeUploads = new Date().toISOString()
    await wait(1000)

    uuidA = (await server.videos.upload({ attributes: { name } })).uuid
    await waitJobs([ server ])
    await wait(1000)

    uuidB = (await server.videos.upload({ attributes: { name, originallyPublishedAt: original } })).uuid
    await waitJobs([ server ])
    await wait(1000)

    uuidC = (await server.videos.upload({ attributes: { name } })).uuid
    await waitJobs([ server ])
  })

  it('Should give the original publication date as publishedAt', async function () {
    const videoB = await server.videos.get({ id: uuidB })
    expect(videoB.publishedAt).to.equal(original)
    expect(videoB.originallyPublishedAt).to.equal(original)

    const videoA = await server.videos.get({ id: uuidA })
    expect(videoA.originallyPublishedAt).to.be.null
    expect(new Date(videoA.publishedAt).getTime()).to.be.above(new Date(beforeUploads).getTime())
  })

  it('Should sort the videos list by the original publication date', async function () {
    const { data } = await server.videos.list({ sort: '-publishedAt' })

    expect(data.map(v => v.uuid)).to.deep.equal([ uuidC, uuidA, uuidB ])
    expect(data.find(v => v.uuid === uuidB).publishedAt).to.equal(original)
  })

  it('Should sort the channel videos by the original publication date by default', async function () {
    // No sort parameter: the server's default, -publishedAt
    const { data } = await server.videos.listByChannel({ handle: server.store.channel.name })

    expect(data.map(v => v.uuid)).to.deep.equal([ uuidC, uuidA, uuidB ])
  })

  it('Should sort ascending by the original publication date', async function () {
    const { data } = await server.videos.list({ sort: 'publishedAt' })

    expect(data.map(v => v.uuid)).to.deep.equal([ uuidB, uuidA, uuidC ])
  })

  it('Should filter a search by start date on the original publication date', async function () {
    const body = await server.search.advancedVideoSearch({ search: { search: name, startDate: beforeUploads } })

    expect(body.data.map(v => v.uuid)).to.have.members([ uuidA, uuidC ])
  })

  it('Should filter a search by end date on the original publication date', async function () {
    const body = await server.search.advancedVideoSearch({ search: { search: name, endDate: beforeUploads } })

    expect(body.data.map(v => v.uuid)).to.deep.equal([ uuidB ])
  })

  it('Should list equally relevant search results by the original publication date', async function () {
    const body = await server.search.advancedVideoSearch({ search: { search: name, sort: '-match' } })

    expect(body.data.map(v => v.uuid)).to.deep.equal([ uuidC, uuidA, uuidB ])
  })

  it('Should give the original publication date in the sitemap', async function () {
    const index = await makeGetRequest({ url: server.url, path: '/sitemap.xml?t=original', expectedStatus: HttpStatusCode.OK_200 })
    const pageUrls = [ ...index.text.matchAll(/<loc>([^<]+)<\/loc>/g) ].map(m => m[1])

    let text = ''
    for (const pageUrl of pageUrls) {
      const res = await makeGetRequest({
        url: server.url,
        path: new URL(pageUrl).pathname + '?t=original',
        expectedStatus: HttpStatusCode.OK_200
      })
      text += res.text
    }

    expect(text).to.contain(`<video:publication_date>${original}</video:publication_date>`)
  })

  after(async function () {
    await cleanupTests([ server ])
  })
})
