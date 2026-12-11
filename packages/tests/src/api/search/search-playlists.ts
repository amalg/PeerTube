/* oxlint-disable @typescript-eslint/no-unused-expressions,@typescript-eslint/require-await */

import { expect } from 'chai'
import { VideoPlaylistPrivacy } from '@peertube/peertube-models'
import {
  cleanupTests,
  createSingleServer,
  doubleFollow,
  PeerTubeServer,
  SearchCommand,
  setAccessTokensToServers,
  setDefaultAccountAvatar,
  setDefaultChannelAvatar,
  setDefaultVideoChannel
} from '@peertube/peertube-server-commands'

describe('Test playlists search', function () {
  let server: PeerTubeServer
  let remoteServer: PeerTubeServer
  let command: SearchCommand
  let playlistUUID: string
  let playlistShortUUID: string

  before(async function () {
    this.timeout(120000)

    const servers = await Promise.all([
      createSingleServer(1),
      createSingleServer(2)
    ])
    server = servers[0]
    remoteServer = servers[1]

    await setAccessTokensToServers([ remoteServer, server ])
    await setDefaultVideoChannel([ remoteServer, server ])
    await setDefaultChannelAvatar([ remoteServer, server ])
    await setDefaultAccountAvatar([ remoteServer, server ])

    await servers[1].config.disableTranscoding()

    {
      const videoId = (await server.videos.upload()).uuid

      const attributes = {
        displayName: 'Dr. Kenzo Tenma hospital videos',
        privacy: VideoPlaylistPrivacy.PUBLIC,
        videoChannelId: server.store.channel.id
      }
      const created = await server.playlists.create({ attributes })
      playlistUUID = created.uuid
      playlistShortUUID = created.shortUUID

      await server.playlists.addElement({ playlistId: created.id, attributes: { videoId } })
    }

    {
      const videoId = (await remoteServer.videos.upload()).uuid

      const attributes = {
        displayName: 'Johan & Anna Libert music videos',
        privacy: VideoPlaylistPrivacy.PUBLIC,
        videoChannelId: remoteServer.store.channel.id
      }
      const created = await remoteServer.playlists.create({ attributes })

      await remoteServer.playlists.addElement({ playlistId: created.id, attributes: { videoId } })
    }

    {
      const attributes = {
        displayName: 'Inspector Lunge playlist',
        privacy: VideoPlaylistPrivacy.PUBLIC,
        videoChannelId: server.store.channel.id
      }
      await server.playlists.create({ attributes })
    }

    await doubleFollow(server, remoteServer)

    command = server.search
  })

  it('Should make a simple search and not have results', async function () {
    const body = await command.searchPlaylists({ search: 'abc' })

    expect(body.total).to.equal(0)
    expect(body.data).to.have.lengthOf(0)
  })

  it('Should make a search and have results', async function () {
    {
      const search = {
        search: 'tenma',
        start: 0,
        count: 1
      }
      const body = await command.advancedPlaylistSearch({ search })
      expect(body.total).to.equal(1)
      expect(body.data).to.have.lengthOf(1)

      const playlist = body.data[0]
      expect(playlist.displayName).to.equal('Dr. Kenzo Tenma hospital videos')
      expect(playlist.url).to.equal(server.url + '/video-playlists/' + playlist.uuid)
    }

    {
      const search = {
        search: 'Anna Livert music',
        start: 0,
        count: 1
      }
      const body = await command.advancedPlaylistSearch({ search })
      expect(body.total).to.equal(1)
      expect(body.data).to.have.lengthOf(1)

      const playlist = body.data[0]
      expect(playlist.displayName).to.equal('Johan & Anna Libert music videos')
    }
  })

  it('Should filter by host', async function () {
    {
      const search = { search: 'tenma', host: server.host }
      const body = await command.advancedPlaylistSearch({ search })
      expect(body.total).to.equal(1)
      expect(body.data).to.have.lengthOf(1)

      const playlist = body.data[0]
      expect(playlist.displayName).to.equal('Dr. Kenzo Tenma hospital videos')
    }

    {
      const search = { search: 'Anna', host: 'example.com' }
      const body = await command.advancedPlaylistSearch({ search })
      expect(body.total).to.equal(0)
      expect(body.data).to.have.lengthOf(0)
    }

    {
      const search = { search: 'video', host: remoteServer.host }
      const body = await command.advancedPlaylistSearch({ search })
      expect(body.total).to.equal(1)
      expect(body.data).to.have.lengthOf(1)

      const playlist = body.data[0]
      expect(playlist.displayName).to.equal('Johan & Anna Libert music videos')
    }
  })

  it('Should filter by UUIDs', async function () {
    for (const uuid of [ playlistUUID, playlistShortUUID ]) {
      const body = await command.advancedPlaylistSearch({ search: { uuids: [ uuid ] } })

      expect(body.total).to.equal(1)
      expect(body.data[0].displayName).to.equal('Dr. Kenzo Tenma hospital videos')
    }

    {
      const body = await command.advancedPlaylistSearch({ search: { uuids: [ 'dfd70b83-639f-4980-94af-304a56ab4b35' ] } })

      expect(body.total).to.equal(0)
      expect(body.data).to.have.lengthOf(0)
    }
  })

  it('Should not display playlists without videos', async function () {
    const search = {
      search: 'Lunge',
      start: 0,
      count: 1
    }
    const body = await command.advancedPlaylistSearch({ search })
    expect(body.total).to.equal(0)
    expect(body.data).to.have.lengthOf(0)
  })

  it('Should sort playlists by display name', async function () {
    const expected = [ 'Dr. Kenzo Tenma hospital videos', 'Johan & Anna Libert music videos' ]

    {
      const body = await command.advancedPlaylistSearch({ search: { sort: 'displayName' } })
      expect(body.data.map(p => p.displayName)).to.deep.equal(expected)
    }

    {
      const body = await command.advancedPlaylistSearch({ search: { sort: '-displayName' } })
      expect(body.data.map(p => p.displayName)).to.deep.equal([ ...expected ].reverse())
    }
  })

  describe('Extended search', function () {
    before(async function () {
      this.timeout(60000)

      const videoId = (await server.videos.upload()).uuid

      const attributes = {
        displayName: 'My Cool Playlist',
        description: 'A curated collection of retro gaming speedruns',
        privacy: VideoPlaylistPrivacy.PUBLIC,
        videoChannelId: server.store.channel.id
      }
      const created = await server.playlists.create({ attributes })

      await server.playlists.addElement({ playlistId: created.id, attributes: { videoId } })
    })

    it('Should not find playlist by description when extended search is disabled', async function () {
      await server.config.updateExistingConfig({ newConfig: { search: { extendedSearch: { enabled: false } } } })

      const body = await command.searchPlaylists({ search: 'retro gaming speedruns' })
      expect(body.total).to.equal(0)
    })

    it('Should find playlist by description when extended search is enabled', async function () {
      await server.config.updateExistingConfig({ newConfig: { search: { extendedSearch: { enabled: true } } } })

      const body = await command.searchPlaylists({ search: 'retro gaming speedruns' })
      expect(body.total).to.be.greaterThan(0)
      expect(body.data[0].displayName).to.equal('My Cool Playlist')
    })

    after(async function () {
      await server.config.updateExistingConfig({ newConfig: { search: { extendedSearch: { enabled: false } } } })
    })
  })

  describe('Hard split search', function () {
    before(async function () {
      this.timeout(60000)

      const videoId = (await server.videos.upload()).uuid

      const attributes = {
        displayName: 'Hard split alpha playlist',
        description: 'This description contains the bravo keyword',
        privacy: VideoPlaylistPrivacy.PUBLIC,
        videoChannelId: server.store.channel.id
      }
      const created = await server.playlists.create({ attributes })

      await server.playlists.addElement({ playlistId: created.id, attributes: { videoId } })
    })

    it('Should only return playlists containing every term with hard split', async function () {
      await server.config.updateExistingConfig({ newConfig: { search: { searchMethod: 'hard-split' } } })

      const body = await command.searchPlaylists({ search: 'alpha bravo' })
      expect(body.total).to.equal(1)
      expect(body.data[0].displayName).to.equal('Hard split alpha playlist')
    })

    it('Should not return playlists when a term is not found anywhere', async function () {
      const body = await command.searchPlaylists({ search: 'alpha charlie' })
      expect(body.total).to.equal(0)
    })

    it('Should only use the first 10 different words of a hard split search', async function () {
      // The 10 different words of the name and the description, a repeated one, then an 11th word found nowhere
      const body = await command.searchPlaylists({
        search: 'hard split alpha playlist ALPHA this description contains the bravo keyword charlie'
      })
      expect(body.total).to.equal(1)
      expect(body.data[0].displayName).to.equal('Hard split alpha playlist')
    })

    after(async function () {
      await server.config.updateExistingConfig({ newConfig: { search: { searchMethod: 'default' } } })
    })
  })

  after(async function () {
    await cleanupTests([ server, remoteServer ])
  })
})
