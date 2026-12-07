// 근무지 목록 담당자 이름 테스트 — 서버가 싣는 이름을 먼저, 없으면 명부에서(QA 2026-11-02 PARTNER-05)
import { describe, expect, it } from 'vitest'
import { worksiteContactNames, worksiteStaffName } from '../app/utils/dbo'

const ID = 'd5997010-0000-4000-8000-000000000001'

describe('worksiteStaffName', () => {
  // 수요처 계정 — 명부를 못 받아 목록이 비어도 서버가 실은 이름이 보인다
  it('서버가 실은 이름을 먼저 쓴다', () => {
    expect(worksiteStaffName({ name: '김미영' }, [], ID)).toBe('김미영')
    expect(worksiteStaffName({ name: '김미영' }, [{ id: ID, name: '다른 이름' }], ID)).toBe('김미영')
  })

  // 옛 서버거나 서버가 이름을 못 읽어 칸이 빠졌다 — 예전처럼 명부에서 찾는다
  it('칸이 없으면 명부에서 찾고, 없으면 id 다', () => {
    expect(worksiteStaffName(undefined, [{ id: ID, name: '김미영' }], ID)).toBe('김미영')
    expect(worksiteStaffName(undefined, [], ID)).toBe(ID)
  })

  it('이름이 비어 오면 명부로 넘어간다', () => {
    expect(worksiteStaffName({ name: null }, [{ id: ID, name: '김미영' }], ID)).toBe('김미영')
  })

  it('지정 전이면 —', () => {
    expect(worksiteStaffName(null, [], null)).toBe('—')
    expect(worksiteStaffName(undefined, [], null)).toBe('—')
  })
})

// QA 438 — 한 근무지에 수요처 담당자가 여럿이다. 서버가 명부 근무지(권한 칸) 기준으로 전원을 싣는다
describe('worksiteContactNames', () => {
  const OTHER = 'd5997010-0000-4000-8000-000000000002'
  const legacy = { manager_directory_id: ID, manager: { id: ID, name: '엄정욱' } }

  it('서버가 실은 수요처 담당자 전원을 그 순서대로 쓴다 — 예전 한 칸은 보지 않는다', () => {
    expect(
      worksiteContactNames({ ...legacy, contacts: [{ id: OTHER, name: '안석우' }, { id: ID, name: '엄정욱' }] }, []),
    ).toEqual(['안석우', '엄정욱'])
    expect(worksiteContactNames({ ...legacy, contacts: [] }, [])).toEqual([])
  })

  it('이름이 비어 오면 명부에서 찾고, 없으면 id 다', () => {
    expect(worksiteContactNames({ manager_directory_id: null, contacts: [{ id: ID, name: null }] }, [{ id: ID, name: '김수요' }])).toEqual(['김수요'])
    expect(worksiteContactNames({ manager_directory_id: null, contacts: [{ id: ID, name: null }] }, [])).toEqual([ID])
  })

  // 옛 서버거나 서버가 수요처 담당자를 못 읽어 칸이 빠졌다 — 예전 한 칸으로 대신한다
  it('칸이 없으면 예전 표시 칸 한 명, 그것도 없으면 빈 목록', () => {
    expect(worksiteContactNames(legacy, [])).toEqual(['엄정욱'])
    expect(worksiteContactNames({ manager_directory_id: null }, [])).toEqual([])
  })
})
