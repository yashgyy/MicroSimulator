const EXAMPLES=[
{g:'Basics',name:'Add two numbers',cyc:1,tip:'Two values, one add.',src:`    li   x1, 2          # x1 = 2
    li   x2, 3          # x2 = 3
    add  x3, x1, x2     # x3 = 2 + 3
`},
{g:'Basics',name:'Multiply',cyc:1,tip:'A multiply takes 3 cycles, and the add after it waits for it.',src:`    li   x1, 6          # x1 = 6
    li   x2, 7          # x2 = 7
    mul  x3, x1, x2     # x3 = 6 * 7, takes 3 cycles
    addi x4, x3, 1      # waits for the multiply: x4 = 43
`},
{g:'Basics',name:'Swap two registers',cyc:1,tip:'Three copies swap x1 and x2. Rename does each copy by pointing a name at a physical register that already holds the value (move elimination), so none of them runs on a unit: watch the register map.',src:`    li   x1, 1          # x1 = 1
    li   x2, 2          # x2 = 2
    add  x3, x1, x0     # keep a copy of x1
    add  x1, x2, x0     # x1 = 2
    add  x2, x3, x0     # x2 = 1
`},
{g:'Basics',name:'Copies for free (move elimination)',cyc:4,tip:'Each mv copies a register. Rename does it by pointing the new name at the physical register that already holds the value, so a copy never uses an integer unit, and the addi after it doesn\u2019t wait for it. This takes 11 cycles; if every copy ran on a unit like an add, it would take 15.',src:`# A chain where every other step is a copy.
    li   x1, 1
    mv   x2, x1         # copy: done at rename
    addi x3, x2, 1      # x3 = 2
    mv   x4, x3         # copy
    addi x5, x4, 1      # x5 = 3
    mv   x6, x5         # copy
    addi x7, x6, 1      # x7 = 4
    mv   x8, x7         # copy
    addi x9, x8, 1      # x9 = 5
`},
{g:'Basics',name:'Clear a register (zero idiom)',cyc:5,tip:'xor x3, x3, x3 always gives 0, whatever x3 holds. Rename spots this and points x3 at p0, x0\u2019s register, which always holds 0, so the xor doesn\u2019t wait for the slow divide and the addi chain starts at once. 18 cycles; if the xor waited for x3 like a normal xor, it would take 22.',src:`# Clearing a register with xor: the result is 0 whatever x3 held,
# so it doesn't wait for the slow divide that last wrote x3.
    li   x1, 100
    li   x2, 7
    div  x3, x1, x2     # x3 = 14, takes 8 cycles
    xor  x3, x3, x3     # x3 = 0: a zero idiom, done at rename
    addi x3, x3, 1      # these run straight away
    addi x3, x3, 1
    addi x3, x3, 1
    addi x3, x3, 1
    addi x3, x3, 1
    addi x3, x3, 1      # x3 = 6
`},
{g:'Basics',name:'Add to a register, write it back',cyc:4,tip:'Each addi reads x1 and writes x1 again, so each one waits for the one before. Rename gives every new x1 its own physical register.',src:`    li   x1, 10         # x1 = 10
    addi x1, x1, 5      # read x1, add 5, write x1 again: x1 = 15
    addi x1, x1, 5      # again: x1 = 20
    addi x1, x1, 5      # again: x1 = 25
`},
{g:'Basics',name:'Count down in a loop',cyc:1,tip:'A small loop: the branch goes back until x1 is 0.',src:`    li   x1, 3          # count down from 3
loop:
    addi x1, x1, -1     # one less
    bne  x1, x0, loop   # go round again until x1 = 0
    li   x2, 99         # done: x2 = 99
`},
{g:'Basics',name:'Independent instructions',cyc:4,tip:'Nothing depends on anything else, so the 2-wide core moves them through in pairs. Try width 1 or 4 in the settings.',src:`# Six instructions that don't depend on each other.
# The core is 2-wide: two per stage, every cycle.
    li   x1, 1
    li   x2, 2
    li   x3, 3
    li   x4, 4
    li   x5, 5
    li   x6, 6
`},
{g:'Basics',name:'A chain of dependent adds',cyc:6,tip:'Each add waits in its station (shown as "wait") until the add before it puts its result on the common data bus.',src:`# Each add needs the result of the one before,
# so they have to run one after another.
    li   x1, 1
    add  x2, x1, x1     # needs x1
    add  x3, x2, x2     # needs x2
    add  x4, x3, x3     # needs x3
    add  x5, x4, x4     # needs x4
`},
{g:'Basics',name:'Out of order: skip a slow divide',cyc:6,tip:'The divide takes 8 cycles. Watch the independent adds issue and finish while it works, then switch Issue order to "In order" and compare.',src:`# The divide takes 8 cycles. Instructions that don't need
# its result run while it works.
    li   x1, 100
    li   x2, 7
    div  x3, x1, x2
    add  x4, x3, x1     # needs x3: has to wait
    li   x5, 1
    li   x6, 2
    add  x7, x5, x6     # independent: runs early
    add  x8, x7, x6
    mul  x9, x8, x8
    addi x10, x9, 3
    add  x11, x10, x4
`},
{g:'Basics',name:'Finish out of order, commit in order',cyc:7,tip:'The two addi finish before the multiply (✓ in the reorder buffer), but commit waits until the multiply at the head is done.',src:`# The multiply takes 3 cycles; the addi after it finish first.
# They still commit after it, so results appear in program order.
    li   x1, 6
    li   x2, 7
    mul  x3, x1, x2     # slow
    addi x4, x0, 1      # fast, finishes first
    addi x5, x0, 2      # fast, finishes first
`},
{g:'Basics',name:'The reorder buffer throws away a wrong guess',cyc:6,tip:'The li after the branch enter the reorder buffer, but the branch was guessed wrong, so they are removed and never commit.',src:`# The li after the branch run before the branch is
# checked, but only sit in the reorder buffer. When
# the guess turns out wrong, they are thrown away and
# never change x3 or x4.
    li   x1, 5
    li   x2, 5
    beq  x1, x2, same   # taken, but fetch guesses not taken
    li   x3, 99         # wrong path: never committed
    li   x4, 99         # wrong path: never committed
same:
    li   x5, 1          # the real next instruction
`},
{g:'Hazards',name:'Read after write: wait for the value',cyc:4,tip:'Each add needs the one before it, so they run one at a time.',src:`    li   x1, 4          # x1 = 4
    add  x2, x1, x1     # needs x1: waits for the li
    add  x3, x2, x2     # needs x2: waits again
    add  x4, x3, x3     # needs x3: x4 = 32
`},
{g:'Hazards',name:'Write after read: rename keeps the old value',cyc:5,tip:'The li writes x2 while the add still needs the old x2. Renaming gives each its own physical register.',src:`    li   x1, 40
    li   x2, 4
    div  x3, x1, x2     # slow: x3 = 10, takes 8 cycles
    add  x4, x3, x2     # reads the old x2 (4), waits for the divide
    li   x2, 3          # writes x2 while the add still needs the old one
    mul  x5, x2, x2     # uses the new x2: x5 = 9
    mul  x6, x5, x2     # x6 = 27
`},
{g:'Hazards',name:'Write after write: the newer value wins',cyc:5,tip:'x3 is written twice and the second write finishes first. The register map makes the later one the real x3.',src:`    li   x1, 30
    li   x2, 5
    div  x3, x1, x2     # slow: x3 = 6
    li   x3, 2          # writes x3 again, and finishes first
    mul  x4, x3, x3     # uses the newer x3: x4 = 4
    mul  x5, x4, x3     # x5 = 8
`},
{g:'Hazards',name:'Why a register map and physical registers',cyc:5,tip:'Three x1 values are alive at once, in three physical registers. The map just points x1 at the newest; older instructions keep reading their own copy.',src:`# x1 is written three times. All three values are
# needed at once, so each lives in its own physical
# register. The register map only says which one is
# the newest x1.
    li   x1, 100        # first x1
    li   x2, 4
    div  x3, x1, x2     # slow: still needs the first x1 (100)
    li   x1, 7          # second x1
    add  x4, x1, x1     # needs the second x1: x4 = 14
    li   x1, 3          # third x1
    add  x5, x1, x1     # needs the third x1: x5 = 6
`},
{g:'Hazards',name:'Reuse one register many times',cyc:4,tip:'Every write to x5 gets a fresh physical register, so the multiplies don’t wait for each other.',src:`# x5 is reused for each multiply, but every
# copy gets its own physical register.
    li   x1, 2
    mul  x5, x1, x1     # x5 = 4
    add  x6, x5, x0     # x6 = 4
    mul  x5, x1, x1     # x5 again
    add  x6, x6, x5     # x6 = 8
    mul  x5, x1, x1     # x5 again
    add  x6, x6, x5     # x6 = 12
`},
{g:'Hazards',name:'Renaming across loop passes',cyc:10,tip:'Each pass reuses x3 and x4, but gets new physical registers, so passes overlap.',src:`# Each pass uses the same registers, so renaming
# lets the next pass start before this one ends.
.data 0x100 1 2 3 4
    li   x1, 0x100
    li   x2, 4
loop:
    lw   x3, 0(x1)      # same x3 every pass
    mul  x4, x3, x3     # same x4 every pass
    add  x5, x5, x4     # sum of squares: x5 = 30
    addi x1, x1, 4
    addi x2, x2, -1
    bne  x2, x0, loop
`},
{g:'Hazards',name:'Register renaming',cyc:6,tip:'x1 is written twice. Rename points the second x1 at a fresh physical register (watch the Register map), so "li x1, 5" and the addi go ahead while the divide still reads the old x1.',src:`# x1 is reused for an unrelated value. Without renaming,
# the second li would have to wait for the divide to read x1.
    li   x1, 100
    li   x2, 3
    div  x3, x1, x2     # reads the first x1 (slow)
    li   x1, 5          # new x1: renamed, doesn't wait
    addi x4, x1, 1      # uses the new x1, so x4 = 6
`},
{g:'Hazards',name:'One divider: wait for the unit',cyc:7,tip:'The divider is not pipelined. The second divide has its inputs ready but stays in its station until the unit is free.',src:`# The divider handles one divide at a time.
    li   x1, 90
    li   x2, 3
    div  x3, x1, x2     # 8 cycles
    div  x4, x1, x1     # ready, but the divider is busy
    add  x5, x3, x4
`},
{g:'Hazards',name:'Reorder buffer fills up',cyc:9,cfg:{rob:4},tip:'This example uses a 4-entry reorder buffer. The divide at the head blocks commit, the buffer fills, and rename stalls even though the li instructions are independent.',src:`# Only 4 reorder buffer entries (see Core settings).
# Nothing can commit past the slow divide, so the
# buffer fills up and the front end stalls.
    li   x1, 50
    li   x2, 5
    div  x3, x1, x2
    li   x4, 1
    li   x5, 2
    li   x6, 3
    li   x7, 4
    li   x8, 5
`},
{g:'Hazards',name:'Out of physical registers',cyc:10,cfg:{prf:24},tip:'This example uses 24 physical registers, and x0 to x15 already hold 16 of them. Each li needs a fresh one, and none is freed until an older instruction commits, so rename stalls behind the slow divide.',src:`# Only 24 physical registers (see Core settings): 16 hold
# x0-x15, leaving 8 free for new results. Nothing frees
# a register until it commits, and the divide blocks commit.
    li   x1, 50
    li   x2, 5
    div  x3, x1, x2
    li   x4, 1
    li   x5, 2
    li   x6, 3
    li   x7, 4
    li   x8, 5
    li   x9, 6
    li   x10, 7
    li   x11, 8
`},
{g:'Exceptions',name:'Divide by zero, with a handler',cyc:9,tip:'The addi after the divide finish early, but when the divide reaches commit it raises the exception: everything younger is thrown away and fetch jumps to "handler". x5 and x6 never change.',src:`# Dividing by zero raises an exception. It is only acted on
# when the divide reaches the head of the reorder buffer, so
# the registers show exactly the state before it (precise).
    li   x1, 10
    li   x2, 0
    div  x4, x1, x2     # divide by zero!
    addi x5, x0, 5      # finishes early, then thrown away
    addi x6, x0, 6      # finishes early, then thrown away
    j    done
handler:                # the core jumps here
    li   x7, -1
done:
`},
{g:'Exceptions',name:'Bad memory address',cyc:6,tip:'The load reads from 0x102, which is not a multiple of 4. There is no handler label, so the program stops at the load; the addi after it never commits.',src:`# Words must sit at multiples of 4. Loading from 0x102
# raises an exception. With no "handler:" label the
# program stops there, as an operating system would stop it.
.data 0x100 7
    li   x1, 0x102
    li   x2, 1
    lw   x3, 0(x1)      # bad address
    addi x4, x2, 1      # never commits
`},
{g:'Memory',name:'Load and store',cyc:9,tip:'The first load misses in the L1 data cache and waits for main memory. The second load uses the same cache line. The store writes 42 to memory when it commits.',src:`# Read two numbers from memory, add them,
# and store the sum back.
.data 0x100 20 22
    li   x1, 0x100      # address of the data
    lw   x2, 0(x1)      # load 20: misses in the L1 cache
    lw   x3, 4(x1)      # load 22: same cache line
    add  x4, x2, x3     # 20 + 22 = 42
    sw   x4, 8(x1)      # store 42 at 0x108
`},
{g:'Memory',name:'Load, then use it',cyc:6,tip:'The addi that needs the loaded value waits; the independent addi after it does not.',src:`# A load followed straight away by an instruction that uses it.
.data 0x100 7
    li   x1, 0x100
    lw   x2, 0(x1)      # cache miss: slow
    addi x3, x2, 1      # needs x2: waits for the load
    addi x4, x0, 9      # independent: goes ahead
`},
{g:'Memory',name:'Cache hits and misses',cyc:5,tip:'The first load misses and asks main memory for the whole 16-byte line 0x100–0x10f. The loads from 0x104 and 0x108 want the same line, so they wait for that same fill instead of asking again. The line arrives in cycle 18. The last load can\u2019t even be renamed until the first one commits, because the 3 entries of the load queue are full. Then it runs and hits: it reads 8 straight from the cache. The cache box says what each access did.',src:`# The first load misses in L1 and waits for memory.
# The next two want the same line, so they wait for that
# same fill. Independent adds keep the core busy.
.data 0x100 5 6 7 8
    li   x1, 0x100
    lw   x2, 0(x1)      # miss: the line comes from memory
    lw   x3, 4(x1)      # same line, already on its way
    add  x4, x2, x3
    li   x5, 10
    addi x6, x5, 1
    addi x7, x6, 1
    addi x8, x7, 1
    lw   x9, 8(x1)      # same line again
    add  x10, x4, x9
    sub  x12, x9, x9    # x12 = 0, but only once x9 has arrived
    lw   x11, 0x10c(x12) # the line is in the cache now: a hit
`},
{g:'Memory',name:'Read the same word twice',cyc:5,tip:'The first load misses; the second finds the word in the cache.',src:`# The word at 0x100 holds its own address, 0x100,
# so the second load reads the same place again.
.data 0x100 0x100
    li   x1, 0x100
    lw   x2, 0(x1)      # miss: the line comes from memory
    lw   x3, 0(x2)      # same address again: hit
`},
{g:'Memory',name:'Follow a chain of pointers',cyc:5,tip:'One miss brings in 4 words, so the next 3 loads hit.',src:`# Each word holds the address of the next one, so
# every load has to wait for the one before it.
.data 0x100 0x104 0x108 0x10c 0x110 0x114 0x118
    li   x1, 0x100
    lw   x1, 0(x1)      # miss: brings in 0x100-0x10f
    lw   x1, 0(x1)      # hit: same line
    lw   x1, 0(x1)      # hit
    lw   x1, 0(x1)      # hit
    lw   x1, 0(x1)      # miss: next line, 0x110-0x11f
    lw   x1, 0(x1)      # hit
`},
{g:'Memory',name:'Two lines in different sets',cyc:5,tip:'Each line has its own set, so both stay in the cache.',src:`# 0x100 and 0x110 go in different sets, so both stay.
.data 0x100 0x110
.data 0x110 0x100
    li   x1, 0x100
    lw   x1, 0(x1)      # miss: 0x100 into set 0
    lw   x1, 0(x1)      # miss: 0x110 into set 1
    lw   x1, 0(x1)      # 0x100 again: hit
    lw   x1, 0(x1)      # 0x110 again: hit
`},
{g:'Memory',name:'Three lines fight over one set',cyc:31,tip:'Set 0 holds only 2 lines, so the third pushes out the first.',src:`# 0x100, 0x140 and 0x180 all go in cache set 0,
# which only holds 2 lines.
.data 0x100 0x140
.data 0x140 0x180
.data 0x180 0x100
    li   x1, 0x100
    lw   x1, 0(x1)      # miss: 0x100 into set 0
    lw   x1, 0(x1)      # miss: 0x140 into set 0
    lw   x1, 0(x1)      # miss: 0x180 pushes out 0x100
    lw   x1, 0(x1)      # 0x100 again: miss, it was pushed out
`},
{g:'Memory',name:'Add up an array twice',cyc:6,tip:'The first pass misses; the second finds the numbers in the cache.',src:`# Add up the same 4 numbers twice. The first pass
# misses; the second finds them all in the cache.
.data 0x100 1 2 3 4
    li   x3, 0          # sum
    li   x4, 2          # two passes
pass:
    li   x1, 0x100
    li   x2, 4          # 4 numbers
loop:
    lw   x5, 0(x1)
    add  x3, x3, x5     # sum = sum + number
    addi x1, x1, 4
    addi x2, x2, -1
    bne  x2, x0, loop
    addi x4, x4, -1
    bne  x4, x0, pass   # x3 = 20 at the end
`},
{g:'Memory',name:'Load goes ahead of an unknown store',cyc:6,cfg:{spec:1},tip:'Loads past unknown stores is set to Go ahead. The load doesn’t wait for the store’s address: 22 cycles instead of 30.',src:`# The store's address comes from a slow divide.
# The load reads a different address, so it can
# safely go ahead without waiting for the store.
.data 0x200 9
    li   x1, 0x400
    li   x2, 4
    li   x7, 1
    div  x3, x1, x2     # slow: x3 = 0x100
    sw   x7, 0(x3)      # address unknown until the divide is done
    lw   x5, 0x200(x0)  # reads 0x200: not the store's address
    add  x6, x5, x5     # x6 = 18
`},
{g:'Memory',name:'Load guessed wrong: replay',cyc:16,cfg:{spec:1},tip:'The load went ahead but read the same address the store writes, so it is thrown away and fetched again. Next pass it waits.',src:`# Same idea, but this time the load reads the very
# address the store writes. Going ahead gives it the
# old value, so it has to be replayed.
.data 0x100 5
    li   x1, 0x400
    li   x2, 4
    li   x7, 1
    li   x9, 2          # two passes
loop:
    div  x3, x1, x2     # slow: x3 = 0x100
    sw   x7, 0(x3)      # writes 0x100, address known late
    lw   x5, 0x100(x0)  # reads 0x100 too: must get the stored value
    add  x6, x5, x7     # x6 = x5 + 1
    addi x7, x7, 1
    addi x9, x9, -1
    bne  x9, x0, loop   # pass 2: the load now waits, no replay
`},
{g:'Memory',name:'Store, then load (forwarding)',cyc:7,tip:'The load from 0x400 takes its value straight from the store ahead of it, before the store reaches memory.',src:`# A load right after a store to the same address gets
# its value straight from the store.
# A load can't start until every older store knows its address.
    li   x1, 0x400
    li   x2, 42
    mul  x3, x2, x2
    sw   x3, 0(x1)
    lw   x4, 0(x1)      # forwarded from the store
    lw   x5, 4(x1)      # different address: from the cache
    add  x6, x4, x5
`},
{g:'Branches',name:'Branch misprediction',cyc:5,tip:'The predictor guesses "not taken", but the branch is taken. The two wrong-path addi are fetched, then thrown away (✕) and fetch restarts at "equal".',src:`# The branch predictor starts out guessing "not taken".
# This branch is taken, so the guess is wrong.
    li   x1, 5
    li   x2, 5
    beq  x1, x2, equal  # taken, because x1 == x2
    addi x3, x0, 111    # wrong path
    addi x4, x0, 222    # wrong path
equal:
    addi x5, x0, 1      # correct path
    addi x6, x0, 2
`},
{g:'Branches',name:'Equality branch checked in decode',cyc:6,cfg:{eb:1},tip:'beq only asks "is x1 equal to x2?", a quick check. Both values are already known when it reaches Decode (stage 2), so the core checks it there and redirects fetch at once, throwing away only what was just fetched. Set "Check beq / bne in" to Execute to compare: 16 cycles instead of 13. blt and bge, which compare sizes, always wait for execute.',src:`# beq and bne only test whether two values are equal.
# That check is quick, so this core does it in Decode
# whenever both values are already known.
    li   x1, 5
    li   x2, 5
    addi x7, x0, 7      # some independent work, so that
    addi x8, x0, 8      # x1 and x2 are ready by the time
    addi x9, x0, 9      # the branch reaches Decode
    addi x10, x0, 10
    addi x11, x0, 11
    addi x12, x0, 12
    beq  x1, x2, equal  # taken; the predictor guesses not taken
    addi x3, x0, 111    # wrong path
    addi x4, x0, 222    # wrong path
equal:
    addi x5, x0, 1
    addi x6, x0, 2
`},
{g:'Branches',name:'Predictor learns a loop',cyc:6,tip:'Watch the counter in the Branch predictor box: it starts at "not taken", is wrong the first time, learns "taken", then is wrong once more when the loop ends.',src:`# A loop that runs 4 times.
    li   x1, 0
    li   x2, 4
loop:
    addi x1, x1, 1
    blt  x1, x2, loop   # taken 3 times, then not taken
    addi x3, x0, 7
`},
{g:'Branches',name:'Unconditional jump',cyc:2,tip:'The first time fetch meets this j, it is not in the branch target buffer, so fetch does not know it is a jump and carries straight on. In cycle 2 decode spots it: the group fetch has just read on the old path is thrown away (✕ rows in Fetch), and fetch restarts at "over" one cycle late. Set the branch target buffer to Perfect to compare.',src:`# j always jumps, but fetch only knows that once the jump
# is in the branch target buffer. Until then, decode has to catch it.
    li   x1, 1
    j    over
    li   x1, 99         # skipped
over:
    addi x2, x1, 1      # x2 = 2
`},
{g:'Branches',name:'Branch target buffer learns a jump',cyc:4,tip:'The first time round, the j is not in the branch target buffer: fetch carries straight on, and in cycle 4 decode catches the jump and throws away what was fetched behind it. From then on the buffer knows it, so fetch jumps straight back to "loop" and only the slot behind the j in the same fetch group is dropped (dashed ✕ rows).',src:`# A loop that ends with a jump back to the top.
# Watch the Branch target buffer box: the j is added the first time,
# and from then on fetch follows it straight away.
    li   x1, 0
    li   x2, 3
loop:
    addi x1, x1, 1
    beq  x1, x2, out    # leave after 3 times round
    j    loop
    addi x9, x0, 99     # never runs
out:
    addi x3, x0, 7
`},
{g:'Branches',name:'Loop over an array',cyc:16,tip:'The predictor learns the loop branch, so fetch runs ahead and iterations overlap.',src:`# Add up 8 numbers. The branch predictor learns the loop,
# so the core keeps fetching ahead and overlaps iterations.
.data 0x200 3 1 4 1 5 9 2 6
    li   x1, 0x200     # pointer
    li   x2, 8         # count
    li   x3, 0         # sum
loop:
    lw   x4, 0(x1)
    add  x3, x3, x4
    addi x1, x1, 4
    addi x2, x2, -1
    bne  x2, x0, loop
    sw   x3, 0x40(x1)
`},
{g:'Branches',name:'Branch that is hard to guess',cyc:20,tip:'The if inside the loop depends on the data, so the predictor is often wrong. Count the ✕ rows in the timeline.',src:`# The if inside this loop depends on the data, so the
# predictor often guesses wrong.
.data 0x500 1 0 1 1 0 1 0 0
    li   x1, 0x500
    li   x2, 8
    li   x3, 0
loop:
    lw   x4, 0(x1)
    beq  x4, x0, skip
    addi x3, x3, 10
skip:
    addi x1, x1, 4
    addi x2, x2, -1
    bne  x2, x0, loop
`},
{g:'Functions',name:'Call a function once',cyc:2,tip:'The simplest call: go to a function, then come back.',src:`    call setup        # go to setup
    addi x3, x2, 1    # back here: x3 = 6
    j    done
setup:
    li   x2, 5        # x2 = 5
    ret               # go back to where it was called from
done:
`},
{g:'Functions',name:'Pass a value in, get one back',cyc:2,tip:'The value goes in x10 and the answer comes back in x10.',src:`    li   x10, 7       # the value to pass in
    call square       # go to square
    addi x11, x10, 0  # back here: x11 = 49
    j    done
square:
    mul  x10, x10, x10  # x10 = 7 * 7
    ret               # go back
done:
`},
{g:'Functions',name:'Call a function in a loop',cyc:2,tip:'The same call three times: after the first, fetch already knows the way there and back.',src:`    li   x2, 3        # call it 3 times
loop:
    call add_one      # go to add_one
    addi x2, x2, -1   # back here: one fewer to go
    bne  x2, x0, loop
    j    done
add_one:
    addi x3, x3, 1    # x3 = x3 + 1
    ret               # go back
done:
`},
{g:'Functions',name:'Function call and return',cyc:2,tip:'One function, called from two places. Try the return address stack set to Off.',src:`    li   x5, 3
    call double       # go to double
    addi x7, x6, 1    # back here: x7 = 7
    li   x5, 10
    call double       # go to double again
    addi x8, x6, 1    # back here this time: x8 = 21
    j    done
double:
    add  x6, x5, x5   # x6 = x5 + x5
    ret               # go back to whichever call it came from
done:
`},
{g:'Functions',name:'Nested calls overflow the stack',cyc:8,cfg:{ras:2},tip:'Three calls deep, but the stack only holds 2 return addresses.',src:`    li   x14, 0x200   # stack pointer
    call a            # main calls a
    addi x10, x0, 1   # back in main
    j    done
a:  addi x14, x14, -4
    sw   x1, 0(x14)   # save a's return address
    call b            # a calls b
    lw   x1, 0(x14)   # load it back
    addi x14, x14, 4
    ret               # back to main
b:  addi x14, x14, -4
    sw   x1, 0(x14)   # save b's return address
    call c            # b calls c
    lw   x1, 0(x14)
    addi x14, x14, 4
    ret               # back to a
c:  addi x11, x0, 7   # x11 = 7
    ret               # back to b
done:
`},
{g:'Floating point',name:'Add two decimals',cyc:2,tip:'fli puts a decimal into an f register. The fadd goes to the floating-point unit, takes 3 cycles, and its f3 gets a register from the FP physical registers, not the integer ones.',src:`    fli  f1, 1.5        # f1 = 1.5
    fli  f2, 2.25       # f2 = 2.25
    fadd f3, f1, f2     # f3 = 3.75, 3 cycles in the FP adder
`},
{g:'Floating point',name:'Integer and FP side by side',cyc:6,tip:'mul and fmul issue in the same cycle, to different units: the multiply / divide unit and the floating-point unit. Each kind of register is renamed in its own map.',src:`    fli  f1, 1.5
    fli  f2, 4
    li   x1, 6
    li   x2, 7
    mul  x3, x1, x2     # integer multiply: 3 cycles
    fmul f3, f1, f2     # FP multiply, at the same time: 4 cycles
    add  x4, x3, x1     # x4 = 48
    fadd f4, f3, f1     # f4 = 7.5
`},
{g:'Floating point',name:'Out of order: skip a slow fdiv',cyc:6,tip:'fdiv takes 12 cycles and blocks its unit. The integer instructions after it don\u2019t need its result, so they run and finish while it works. They still commit after it, in program order.',src:`# fdiv takes 12 cycles. Work that doesn't need its
# result goes ahead on the other units.
    fli  f1, 10
    fli  f2, 4
    fdiv f3, f1, f2     # f3 = 2.5, 12 cycles
    fadd f4, f3, f3     # needs f3: has to wait
    li   x1, 1
    li   x2, 2
    add  x3, x1, x2     # independent: runs early
    mul  x4, x3, x3
    addi x5, x4, 1      # x5 = 10
`},
{g:'Floating point',name:'Whole numbers and decimals (fcvt)',cyc:3,tip:'fcvt copies a value between an x register and an f register. Going back to a whole number cuts off the fraction: 3.5 becomes 3.',src:`    li   x1, 7
    fcvt f1, x1         # f1 = 7.0
    fli  f2, 0.5
    fmul f3, f1, f2     # f3 = 3.5
    fcvt x2, f3         # x2 = 3: the .5 is cut off
`},
{g:'Floating point',name:'Dot product from memory',cyc:8,tip:'Each pass loads two decimals with flw, multiplies them and adds to a running total in f0. The fadd of one pass waits for the one before, while the loads and multiplies of the next pass already run.',src:`# 1.5*2 + 2*3 + 0.5*4 + 4*0.25 = 12
.data 0x100 1.5 2 0.5 4
.data 0x110 2 3 4 0.25
    li   x1, 0x100      # where the first list starts
    li   x2, 4          # 4 pairs
    fli  f0, 0          # running total
loop:
    flw  f1, 0(x1)      # a number from the first list
    flw  f2, 16(x1)     # and its partner from the second
    fmul f3, f1, f2
    fadd f0, f0, f3     # add to the total
    addi x1, x1, 4
    addi x2, x2, -1
    bne  x2, x0, loop
    fsw  f0, 0x20(x1)   # store the answer at 0x130
    fcvt x3, f0         # x3 = 12
`}];
