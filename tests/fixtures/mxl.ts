import { zipSync } from 'fflate'

// Original score for testing: one piano part, two staves, twelve simple measures.
export function scoreXml(repeat = false, measures = 12) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0"><work><work-title>Test piano study</work-title></work>
<part-list><score-part id="P1"><part-name>Piano</part-name><score-instrument id="I1"><instrument-name>Piano</instrument-name></score-instrument><midi-instrument id="I1"><midi-channel>1</midi-channel><midi-program>1</midi-program></midi-instrument></score-part></part-list>
<part id="P1">${Array.from({ length: measures }, (_, i) => `<measure number="${i + 1}">
${i === 0 ? '<attributes><divisions>1</divisions><key><fifths>0</fifths><mode>major</mode></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes><direction><sound tempo="60"/></direction>' : i === 1 ? '<direction><sound tempo="120"/></direction>' : ''}
${repeat && i === 0 ? '<barline location="left"><repeat direction="forward"/></barline>' : ''}
${['C', 'D', 'E', 'F'].map(step => `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type><staff>1</staff></note>`).join('')}
<backup><duration>4</duration></backup><note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration><voice>2</voice><type>whole</type><staff>2</staff></note>
${repeat && i === measures - 1 ? '<barline location="right"><repeat direction="backward"/></barline>' : ''}</measure>`).join('')}</part></score-partwise>`
}

export function mxlFile(xml = scoreXml(), path = 'score.musicxml') {
  return Buffer.from(zipSync({
    mimetype: new TextEncoder().encode('application/vnd.recordare.musicxml'),
    'META-INF/container.xml': new TextEncoder().encode(`<container><rootfiles><rootfile full-path="${path}"/></rootfiles></container>`),
    [path]: new TextEncoder().encode(xml),
  }))
}
