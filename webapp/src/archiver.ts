// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {IAppWindow} from './types'
import {Block} from './blocks/block'
import {Board, IPropertyTemplate} from './blocks/board'
import {createBoard} from './blocks/board'
import {createCard} from './blocks/card'
import {createBoardView} from './blocks/boardView'
import mutator from './mutator'
import {Utils, IDType} from './utils'
import {ArchiveUtils} from '../../import/util/archive'

declare let window: IAppWindow

class Archiver {
    static async exportBoardArchive(board: Board): Promise<void> {
        this.exportArchive(mutator.exportBoardArchive(board.id))
    }

    static async exportFullArchive(teamID: string): Promise<void> {
        this.exportArchive(mutator.exportFullArchive(teamID))
    }

    private static exportArchive(prom: Promise<Response>): void {
        // TODO:  don't download whole archive before presenting SaveAs dialog.
        prom.then((response) => {
            response.blob().
                then((blob) => {
                    const link = document.createElement('a')
                    link.style.display = 'none'

                    const date = new Date()
                    const filename = `archive-${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}.boardarchive`

                    const file = new Blob([blob], {type: 'application/octet-stream'})
                    link.href = URL.createObjectURL(file)
                    link.download = filename
                    document.body.appendChild(link)		// FireFox support

                    link.click()

                    // TODO: Review if this is needed in the future, this is to fix the problem with linux webview links
                    if (window.openInNewBrowser) {
                        window.openInNewBrowser(link.href)
                    }

                    // TODO: Remove or reuse link and revolkObjectURL to avoid memory leak
                })
        })
    }

    private static async importArchiveFromFile(file: File): Promise<void> {
        const response = await mutator.importFullArchive(file)
        if (response.status !== 200) {
            Utils.log('ERROR importing archive: ' + response.text())
        }
    }

    private static async importCSVFromFile(file: File, board?: Board): Promise<void> {
        const text = await file.text()
        if (board) {
            await Archiver.importCSVToBoard(text, board)
        } else {
            const [boards, blocks] = Archiver.parseCSV(text)
            const archive = ArchiveUtils.buildBlockArchive(boards, blocks)
            const blob = new Blob([archive], {type: 'application/octet-stream'})
            const archiveFile = new File([blob], 'csv-import.boardarchive', {type: 'application/octet-stream'})
            const response = await mutator.importFullArchive(archiveFile)
            if (response.status !== 200) {
                Utils.log('ERROR importing CSV: ' + response.text())
            }
        }
    }

    static async importCSVToBoard(csvText: string, board: Board): Promise<void> {
        const lines = csvText.split('\n').map(line => line.trim()).filter(line => line)
        if (lines.length < 2) {
            return
        }
        const headers = lines[0].split(',').map(h => h.trim())
        const propertyMap = new Map<string, string>()
        const nameIndex = headers.findIndex(h => h.toLowerCase() === 'name')
        if (nameIndex !== -1) {
            propertyMap.set('name', 'title')
        }
        // Map other headers to board properties if they match
        board.cardProperties.forEach((prop: IPropertyTemplate) => {
            const headerIndex = headers.findIndex(h => h.toLowerCase() === prop.name.toLowerCase())
            if (headerIndex !== -1) {
                propertyMap.set(prop.name.toLowerCase(), prop.id)
            }
        })

        for (let i = 1; i < lines.length; i++) {
            const cols = lines[i].split(',')
            const cardFields: any = {}
            propertyMap.forEach((propId, header) => {
                const index = headers.findIndex(h => h.toLowerCase() === header)
                if (index !== -1 && cols.length > index) {
                    let value = cols[index].trim()
                    if (value.startsWith('"') && value.endsWith('"')) {
                        value = value.slice(1, -1)
                    }
                    if (propId === 'title') {
                        cardFields.title = value
                    } else {
                        cardFields.properties = cardFields.properties || {}
                        // For select properties, find the option id
                        const prop = board.cardProperties.find(p => p.id === propId)
                        if (prop && prop.type === 'select' && prop.options) {
                            const option = prop.options.find(o => o.value === value)
                            cardFields.properties[propId] = option ? option.id : value
                        } else {
                            cardFields.properties[propId] = value
                        }
                    }
                }
            })
            if (cardFields.title || Object.keys(cardFields.properties || {}).length > 0) {
                // Create card via mutator
                const card = createCard()
                card.id = Utils.createGuid(IDType.Card)
                card.boardId = board.id
                card.parentId = board.id
                if (cardFields.title) {
                    card.title = cardFields.title
                }
                if (cardFields.properties) {
                    card.fields.properties = cardFields.properties
                }
                await mutator.insertBlock(board.id, card, 'import csv')
            }
        }
    }

    static parseCSV(csvText: string): [Board[], Block[]] {
        const lines = csvText.split('\n').map(line => line.trim()).filter(line => line)
        if (lines.length < 2) {
            return [[], []]
        }
        const headers = lines[0].split(',').map(h => h.trim())
        const nameIndex = headers.findIndex(h => h.toLowerCase() === 'name')
        if (nameIndex === -1) {
            return [[], []]
        }
        const board = createBoard()
        board.title = 'Imported from CSV'
        board.id = Utils.createGuid(IDType.Board)
        board.teamId = '' // will be set by import
        board.cardProperties = []

        const view = createBoardView()
        view.title = 'Board View'
        view.fields.viewType = 'board'
        view.boardId = board.id
        view.parentId = board.id
        view.id = Utils.createGuid(IDType.View)

        const blocks: Block[] = [view]
        for (let i = 1; i < lines.length; i++) {
            const cols = lines[i].split(',')
            if (cols.length > nameIndex) {
                let name = cols[nameIndex].trim()
                if (name.startsWith('"') && name.endsWith('"')) {
                    name = name.slice(1, -1)
                }
                if (name) {
                    const card = createCard()
                    card.title = name
                    card.boardId = board.id
                    card.parentId = board.id
                    card.id = Utils.createGuid(IDType.Card)
                    blocks.push(card)
                }
            }
        }
        return [[board], blocks]
    }

    static isValidBlock(block: Block): boolean {
        if (!block.id || !block.boardId) {
            return false
        }

        return true
    }

    static importFullArchive(onComplete?: () => void): void {
        const input = document.createElement('input')
        input.type = 'file'
        input.accept = '.boardarchive'
        input.onchange = async () => {
            const file = input.files && input.files[0]
            if (file) {
                await Archiver.importArchiveFromFile(file)
            }

            onComplete?.()
        }

        input.style.display = 'none'
        document.body.appendChild(input)
        input.click()

        // TODO: Remove or reuse input
    }

    static importCSV(board?: Board, onComplete?: () => void): void {
        const input = document.createElement('input')
        input.type = 'file'
        input.accept = '.csv'
        input.onchange = async () => {
            const file = input.files && input.files[0]
            if (file) {
                await Archiver.importCSVFromFile(file, board)
            }

            onComplete?.()
        }

        input.style.display = 'none'
        document.body.appendChild(input)
        input.click()

        // TODO: Remove or reuse input
    }
}

export {Archiver}
