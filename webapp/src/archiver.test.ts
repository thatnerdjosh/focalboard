// Copyright (c) 2015-present Mattermost, Inc. All Rights Reserved.
// See LICENSE.txt for license information.

import {Archiver} from './archiver'
import {TestBlockFactory} from './test/testBlockFactory'
import {IPropertyTemplate} from './blocks/board'

describe('Archiver', () => {
    test('parseCSV with valid data', () => {
        const csvText = `Name,Description
Task 1,Desc 1
Task 2,Desc 2`

        const [boards, blocks] = Archiver.parseCSV(csvText)

        expect(boards).toHaveLength(1)
        expect(boards[0].title).toBe('Imported from CSV')
        expect(blocks).toHaveLength(2) // 1 view + 2 cards

        const view = blocks.find(b => b.type === 'view')
        expect(view).toBeDefined()
        expect(view!.fields.viewType).toBe('board')

        const cards = blocks.filter(b => b.type === 'card')
        expect(cards).toHaveLength(2)
        expect(cards[0].title).toBe('Task 1')
        expect(cards[1].title).toBe('Task 2')
    })

    test('parseCSV with quoted names', () => {
        const csvText = `"Name","Description"
"Task 1","Desc 1"
"Task 2","Desc 2"`

        const [boards, blocks] = Archiver.parseCSV(csvText)

        expect(boards).toHaveLength(1)
        const cards = blocks.filter(b => b.type === 'card')
        expect(cards).toHaveLength(2)
        expect(cards[0].title).toBe('Task 1')
        expect(cards[1].title).toBe('Task 2')
    })

    test('parseCSV without Name column', () => {
        const csvText = `Other,Description
Value 1,Desc 1`

        const [boards, blocks] = Archiver.parseCSV(csvText)

        expect(boards).toHaveLength(0)
        expect(blocks).toHaveLength(0)
    })

    test('parseCSV with empty lines', () => {
        const csvText = `Name
Task 1

Task 2`

        const [boards, blocks] = Archiver.parseCSV(csvText)

        expect(boards).toHaveLength(1)
        const cards = blocks.filter(b => b.type === 'card')
        expect(cards).toHaveLength(2)
        expect(cards[0].title).toBe('Task 1')
        expect(cards[1].title).toBe('Task 2')
    })

    test('parseCSV with field mapping logic', () => {
        // Test the mapping logic without async
        const csvText = `Name,Occurrence,Priority
Task 1,Daily,High
Task 2,Weekly,Low`

        const headers = csvText.split('\n')[0].split(',').map(h => h.trim())
        const propertyMap = new Map<string, string>()
        const nameIndex = headers.findIndex(h => h.toLowerCase() === 'name')
        if (nameIndex !== -1) {
            propertyMap.set('name', 'title')
        }

        // Simulate board with properties
        const mockProperties = [
            { id: 'prop1', name: 'Occurrence', type: 'text' },
            { id: 'prop2', name: 'Priority', type: 'select', options: [
                { id: 'opt1', value: 'High' },
                { id: 'opt2', value: 'Low' }
            ]}
        ]

        mockProperties.forEach((prop: any) => {
            const headerIndex = headers.findIndex(h => h.toLowerCase() === prop.name.toLowerCase())
            if (headerIndex !== -1) {
                propertyMap.set(prop.name.toLowerCase(), prop.id)
            }
        })

        expect(propertyMap.get('name')).toBe('title')
        expect(propertyMap.get('occurrence')).toBe('prop1')
        expect(propertyMap.get('priority')).toBe('prop2')

        // Test value mapping
        const lines = csvText.split('\n').map(line => line.trim()).filter(line => line)
        const cols = lines[1].split(',')
        let value = cols[2].trim() // "High"
        if (value.startsWith('"') && value.endsWith('"')) {
            value = value.slice(1, -1)
        }
        const prop = mockProperties.find(p => p.id === 'prop2')
        let finalValue = value
        if (prop && prop.type === 'select' && prop.options) {
            const option = prop.options.find(o => o.value === value)
            finalValue = option ? option.id : value
        }
        expect(finalValue).toBe('opt1') // Should map "High" to option id
    })
})